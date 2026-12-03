import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { sendTransactionalEmail } from '../lib/email.server';
import { tokenHash } from '../lib/portalAccess';

const ISSUER = 'https://clerk.truelearners.org';
const redirectSchema = z.string().url().refine(value => {
  try {
    const callback = new URL(value);
    const configuredOrigin = new URL(process.env.ZITE_APP_URL).origin;
    const trustedOrigin = callback.origin === configuredOrigin || (callback.protocol === 'https:' && (callback.hostname === 'truelearners.org' || callback.hostname.endsWith('.truelearners.org')));
    return trustedOrigin && callback.pathname === '/sign-in-return' && !callback.search && !callback.hash;
  } catch { return false; }
}, 'Redirect must use this portal’s secure sign-in return page.');

export const getFamilyPortalClerkConfig = publicFn({ method: 'GET', description: 'Returns the public Clerk sign-in settings for the Family Portal' })
  .handler(async () => {
    const response = await fetch(`${ISSUER}/.well-known/openid-configuration`);
    if (!response.ok) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is unavailable right now.');
    const metadata = await response.json() as { authorization_endpoint?: string };
    if (!metadata.authorization_endpoint) throw new ZiteError('UNAUTHORIZED', 'Family Portal sign-in is not configured yet.');
    return { clientId: process.env.ZITE_FAMILY_PORTAL_CLERK_CLIENT_ID!, issuer: ISSUER, authorizationEndpoint: metadata.authorization_endpoint };
  });

export const exchangeFamilyPortalClerkCode = publicFn({ method: 'POST', description: 'Exchanges a Family Portal Clerk sign-in code for a verified family session' })
  .validator(z.object({ code: z.string().min(1).max(4000), verifier: z.string().min(43).max(128), redirectUri: redirectSchema }))
  .handler(async ({ data }) => {
    const discovery = await fetch(`${ISSUER}/.well-known/openid-configuration`);
    if (!discovery.ok) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is temporarily unavailable.');
    const metadata = await discovery.json() as { token_endpoint?: string; userinfo_endpoint?: string };
    if (!metadata.token_endpoint || !metadata.userinfo_endpoint) throw new ZiteError('UNAUTHORIZED', 'Family Portal sign-in is not configured yet.');
    const tokenResponse = await fetch(metadata.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: data.code, redirect_uri: data.redirectUri, client_id: process.env.ZITE_FAMILY_PORTAL_CLERK_CLIENT_ID!, client_secret: process.env.ZITE_FAMILY_PORTAL_CLERK_CLIENT_SECRET!, code_verifier: data.verifier }) });
    if (!tokenResponse.ok) { console.error('Family Portal Clerk code exchange failed', tokenResponse.status); throw new ZiteError('UNAUTHORIZED', 'We could not complete sign-in. Please try again.'); }
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokens.access_token) throw new ZiteError('UNAUTHORIZED', 'TrueLearners did not complete sign-in. Please try again.');
    const profileResponse = await fetch(metadata.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    if (!profileResponse.ok) throw new ZiteError('UNAUTHORIZED', 'We could not confirm this TrueLearners account. Please sign in again.');
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    const email = profile.email?.trim().toLowerCase();
    if (!profile.sub || !email || profile.email_verified !== true) throw new ZiteError('UNAUTHORIZED', 'Use the verified email address on your TrueLearners account.');
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...raw].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionToken));
    const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    await zite.parentPortalSessions.create({ record: { sessionLabel: `Clerk family portal · ${email}`, tokenHash, moodleUsername: '', familyEmail: email, clerkUserId: profile.sub, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken, email, name: profile.name ?? email };
  });

export const refreshFamilyPortalClerkProfile = publicFn({ method: 'POST', description: 'Refreshes the Family Portal account name and profile photo from Clerk' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: await tokenHash(data.sessionToken) } });
    if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new ZiteError('UNAUTHORIZED', 'Please sign in to the Family Portal again.');
    if (!session.clerkUserId) return null;
    const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(session.clerkUserId)}`, { headers: { authorization: `Bearer ${process.env.ZITE_FAMILY_PORTAL_CLERK_SECRET_KEY}` } });
    if (!response.ok) { console.error('Family Portal Clerk profile refresh failed', response.status); throw new ZiteError('BAD_REQUEST', 'Your TrueLearners profile could not be refreshed. Try again shortly.'); }
    const user = await response.json() as { id?: string; first_name?: string | null; last_name?: string | null; image_url?: string | null };
    if (user.id !== session.clerkUserId) throw new ZiteError('UNAUTHORIZED', 'This TrueLearners profile could not be verified. Please sign in again.');
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    const profileImageUrl = user.image_url?.startsWith('https://') ? user.image_url : '';
    return { name, profileImageUrl };
  });

async function hashSignupCode(email: string, code: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${email}:${code}`));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

const signupIdentity = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(320).toLowerCase(),
  username: z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/).toLowerCase(),
});

export const startFamilyPortalSignup = publicFn({ method: 'POST', description: 'Sends an email verification code to begin Family Portal account creation' })
  .validator(signupIdentity)
  .handler(async ({ data }) => {
    const { records } = await zite.signupVerifications.findAll({ filters: { email: data.email }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 20 });
    const latest = records[0];
    if (latest?.createdAt && Date.now() - Date.parse(latest.createdAt) < 60_000) {
      throw new ZiteError('RATE_LIMITED', 'Please wait a minute before requesting another code.');
    }
    await Promise.all(records.filter(record => !record.used).map(record => zite.signupVerifications.update({ id: record.id, record: { used: true } })));
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const challenge = await zite.signupVerifications.create({ record: { email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName, codeHash: await hashSignupCode(data.email, code), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, used: false } });
    try {
      await sendTransactionalEmail({ to: data.email, subject: 'Your TrueLearners sign-up code', text: `Your verification code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`, html: `<p>Use this code to verify your email and create your TrueLearners account:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>`, fromName: 'TrueLearners Family Portal' });
    } catch (error) {
      await zite.signupVerifications.update({ id: challenge.id, record: { used: true } });
      console.error('Family Portal signup verification email failed', error);
      throw new ZiteError('BAD_REQUEST', 'We could not send a verification code right now. Please try again shortly.');
    }
    return { email: data.email };
  });

export const completeFamilyPortalSignup = publicFn({ method: 'POST', description: 'Verifies a Family Portal signup code and creates the account in Clerk' })
  .validator(signupIdentity.extend({ password: z.string().min(8).max(256), code: z.string().regex(/^[0-9]{6}$/) }))
  .handler(async ({ data }) => {
    const challenge = await zite.signupVerifications.findOne({ filters: { email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName, used: false } });
    if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now()) {
      if (challenge) await zite.signupVerifications.update({ id: challenge.id, record: { used: true } });
      throw new ZiteError('BAD_REQUEST', 'That code has expired. Request a new one and try again.');
    }
    const codeHash = await hashSignupCode(data.email, data.code);
    if (codeHash !== challenge.codeHash) {
      const attempts = Number(challenge.attempts ?? 0) + 1;
      await zite.signupVerifications.update({ id: challenge.id, record: { attempts, used: attempts >= 5 } });
      throw new ZiteError('BAD_REQUEST', attempts >= 5 ? 'Too many incorrect attempts. Request a new code to continue.' : 'That code is incorrect. Check it and try again.');
    }

    let response: Response;
    try {
      response = await fetch('https://api.clerk.com/v1/users', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.ZITE_FAMILY_PORTAL_CLERK_SECRET_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ email_address: [data.email], username: data.username, first_name: challenge.firstName, last_name: challenge.lastName, password: data.password }),
      });
    } catch (error) {
      console.error('Family Portal Clerk account creation request failed', error);
      throw new ZiteError('BAD_REQUEST', 'Account creation is temporarily unavailable. Please try again.');
    }
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { errors?: { code?: string }[] } | null;
      const codes = result?.errors?.map(item => item.code ?? '') ?? [];
      if (codes.some(code => code.includes('identifier_exists'))) throw new ZiteError('CONFLICT', 'An account with this email already exists. Log in or use a different email.');
      if (codes.some(code => code.includes('username_exists'))) throw new ZiteError('CONFLICT', 'That username is already taken. Request a new code and try again.');
      if (codes.some(code => code.includes('password_too_common') || code.includes('password_too_weak'))) throw new ZiteError('BAD_REQUEST', 'Choose a stronger password and try again.');
      if (codes.some(code => code.includes('password_too_short'))) throw new ZiteError('BAD_REQUEST', 'Your password must be at least 8 characters.');
      console.error('Family Portal Clerk account creation rejected', response.status, codes);
      throw new ZiteError('BAD_REQUEST', 'Clerk could not create this account. Check your details and try again.');
    }
    await zite.signupVerifications.update({ id: challenge.id, record: { used: true } });
    return { email: data.email, username: data.username };
  });
