import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { sendTransactionalEmail } from '../lib/email.server';
import { recordReferralEvent } from '../lib/referralEvents.server';
import type { ReferralAttribution } from '../lib/referral';
import { normalize, syncExistingMoodleAccount, tokenHash } from '../lib/portalAccess';

const ISSUER = 'https://clerk.truelearners.org';
const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';
const referralSchema = z.object({
  referralSource: z.string().trim().max(180).optional().default('Direct'),
  referrerHost: z.string().trim().max(255).optional().default(''),
  landingPath: z.string().trim().max(300).optional().default('/'),
  utmSource: z.string().trim().max(180).optional().default(''),
  utmMedium: z.string().trim().max(180).optional().default(''),
  utmCampaign: z.string().trim().max(180).optional().default(''),
});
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
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean };
    const email = normalize(profile.email);
    if (!profile.sub || !email || profile.email_verified !== true) throw new ZiteError('UNAUTHORIZED', 'Use the verified email address on your TrueLearners account.');
    try { await syncExistingMoodleAccount(email); } catch (error) { console.error('Family Portal Moodle account match failed', error instanceof Error ? error.message : 'Unknown Moodle error'); }
    return issueFamilyPortalSession(email, profile.sub);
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

async function hashSignupCode(email: string, code: string) { return tokenHash(`${email}:${code}`); }
async function hashSignupToken(token: string) { return tokenHash(`family-signup:${token}`); }
const signupIdentity = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(320).transform(value => value.toLowerCase()),
  username: z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/).transform(value => value.toLowerCase()),
});

export const startFamilyPortalSignup = publicFn({ method: 'POST', description: 'Sends a Family Portal signup code and secure verification link' })
  .validator(signupIdentity.merge(referralSchema).extend({ returnOrigin: z.literal('https://student.truelearners.org').optional() }))
  .handler(async ({ data }) => {
    const { records } = await zite.signupVerifications.findAll({ filters: { email: data.email }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 30 });
    const own = records.filter(row => row.appScope === 'Family Portal' || !row.appScope);
    if (own[0]?.createdAt && Date.now() - Date.parse(own[0].createdAt) < 60_000) throw new ZiteError('RATE_LIMITED', 'Please wait a minute before requesting another code or link.');
    await Promise.all(own.filter(record => !record.used).map(record => zite.signupVerifications.update({ id: record.id, record: { used: true } })));
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const magicToken = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const challenge = await zite.signupVerifications.create({ record: {
      email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName,
      codeHash: await hashSignupCode(data.email, code), magicLinkTokenHash: await hashSignupToken(magicToken),
      appScope: 'Family Portal', returnPath: '/', expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, used: false,
      referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath,
      utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign,
    } });
    const magicUrl = data.returnOrigin ? new URL('/', data.returnOrigin) : new URL('/sign-up-return', process.env.ZITE_APP_URL);
    if (data.returnOrigin) magicUrl.hash = `family-signup=${magicToken}`;
    else magicUrl.searchParams.set('token', magicToken);
    const link = magicUrl.toString();
    try {
      await sendTransactionalEmail({
        to: data.email, subject: 'Verify your TrueLearners account', fromName: 'TrueLearners Family Portal',
        logo: { url: LOGO, width: 160, height: 50 },
        text: `Your TrueLearners verification code is ${code}. It expires in 10 minutes.\n\nOr verify and continue without entering a code: ${link}\n\nIf you did not request this, ignore this email.`,
        html: `<p style="margin:0 0 16px;">Use this six-digit code to verify your email and create your TrueLearners account:</p><p style="margin:0 0 20px;font-size:28px;font-weight:700;letter-spacing:8px;">${code}</p><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td bgcolor="#3697FD" style="border-radius:8px;background-color:#3697FD;"><a href="${link}" style="display:inline-block;padding:13px 20px;color:#ffffff;text-decoration:none;font-weight:700;">Verify and continue</a></td></tr></table><p style="margin:0 0 8px;font-size:13px;">The code and link expire in 10 minutes. The link works once and returns you to the Family Portal.</p><p style="margin:0;font-size:13px;">If you did not request this, you can ignore the email.</p>`,
        lang: 'en',
      });
    } catch (error) {
      await zite.signupVerifications.update({ id: challenge.id, record: { used: true, magicLinkTokenHash: null } });
      console.error('Family Portal signup verification email failed', error);
      throw new ZiteError('BAD_REQUEST', 'We could not send a verification email right now. Please try again shortly.');
    }
    return { email: data.email };
  });

const signupCompletion = signupIdentity.extend({ password: z.string().min(8).max(256) });
export const completeFamilyPortalSignup = publicFn({ method: 'POST', description: 'Verifies a Family Portal signup code and creates the account in Clerk' })
  .validator(signupCompletion.extend({ code: z.string().regex(/^[0-9]{6}$/) }))
  .handler(async ({ data }) => {
    const challenge = await zite.signupVerifications.findOne({ filters: { email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName, appScope: 'Family Portal', used: false } });
    if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now()) {
      if (challenge) await zite.signupVerifications.update({ id: challenge.id, record: { used: true } });
      throw new ZiteError('BAD_REQUEST', 'That code has expired. Request a new one and try again.');
    }
    const attempts = Number(challenge.attempts ?? 0);
    if (attempts >= 5) throw new ZiteError('RATE_LIMITED', 'Too many attempts. Request a new verification email.');
    if (await hashSignupCode(data.email, data.code) !== challenge.codeHash) {
      const next = attempts + 1;
      await zite.signupVerifications.update({ id: challenge.id, record: { attempts: next, used: next >= 5 } });
      throw new ZiteError('BAD_REQUEST', next >= 5 ? 'Too many incorrect attempts. Request a new code.' : 'That code is incorrect. Check it and try again.');
    }
    return createFamilyAccount(challenge, data.password);
  });

export const completeFamilyPortalSignupWithMagicLink = publicFn({ method: 'POST', description: 'Uses a one-time Family Portal email link to create the verified account' })
  .validator(z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(8).max(256) }))
  .handler(async ({ data }) => {
    const challenge = await zite.signupVerifications.findOne({ filters: { magicLinkTokenHash: await hashSignupToken(data.token), appScope: 'Family Portal', used: false } });
    if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now()) throw new ZiteError('BAD_REQUEST', 'This verification link has expired or was already used. Request a new email.');
    return createFamilyAccount(challenge, data.password);
  });

async function createFamilyAccount(challenge: { id: string; email?: string; username?: string; firstName?: string; lastName?: string; referralSource?: string; referrerHost?: string; landingPath?: string; utmSource?: string; utmMedium?: string; utmCampaign?: string; returnPath?: string }, password: string) {
  const email = normalize(challenge.email);
  if (!email || !challenge.username || !challenge.firstName || !challenge.lastName) throw new ZiteError('BAD_REQUEST', 'This signup request is incomplete. Start again to continue.');
  let response: Response;
  try {
    response = await fetch('https://api.clerk.com/v1/users', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.ZITE_FAMILY_PORTAL_CLERK_SECRET_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email_address: [email], username: challenge.username, first_name: challenge.firstName, last_name: challenge.lastName, password }),
    });
  } catch (error) {
    console.error('Family Portal Clerk account creation request failed', error);
    throw new ZiteError('BAD_REQUEST', 'Account creation is temporarily unavailable. Please try again.');
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { errors?: { code?: string; message?: string; long_message?: string }[] } | null;
    const errors = result?.errors ?? [];
    const codes = errors.map(item => item.code ?? '');
    console.error('Family Portal Clerk account creation rejected', response.status, errors.map(({ code, message }) => ({ code, message })));
    if (codes.some(code => /identifier_exists|form_identifier_exists/.test(code))) throw new ZiteError('CONFLICT', 'A TrueLearners account already uses this email. Choose “Existing family” and sign in, or reset your account password.');
    if (codes.some(code => /username_exists|form_username_exists/.test(code))) throw new ZiteError('CONFLICT', 'That username is already taken. Go back and choose another username.');
    if (codes.some(code => /password_too_common|password_too_weak|password_not_strong|password_pwned/.test(code))) throw new ZiteError('BAD_REQUEST', 'Choose a stronger password that you have not used elsewhere.');
    if (codes.some(code => /password_too_short/.test(code))) throw new ZiteError('BAD_REQUEST', 'Your password must be at least 8 characters.');
    const detail = errors.map(item => item.long_message || item.message).find(Boolean);
    throw new ZiteError({ code: 'BAD_REQUEST', message: `Clerk rejected signup (${codes.join(', ') || response.status}). ${detail ?? ''}`, userFacingMessage: detail ? `Clerk could not create the account: ${detail}` : 'Clerk could not create the account. Check your details or use the login option if you already have an account.' });
  }
  const user = await response.json() as { id?: string };
  if (!user.id) throw new ZiteError('BAD_REQUEST', 'Clerk did not confirm the new account. Please try again.');
  await zite.signupVerifications.update({ id: challenge.id, record: { used: true, magicLinkTokenHash: null } });
  try { await syncExistingMoodleAccount(email); } catch (error) { console.error('New Family Portal account Moodle match failed', error instanceof Error ? error.message : 'Unknown Moodle error'); }
  const attribution: ReferralAttribution = {
    referralSource: challenge.referralSource ?? 'Direct', referrerHost: challenge.referrerHost ?? '', landingPath: challenge.landingPath ?? '/',
    utmSource: challenge.utmSource ?? '', utmMedium: challenge.utmMedium ?? '', utmCampaign: challenge.utmCampaign ?? '',
  };
  try { await recordReferralEvent('Family Portal', 'Family Signup', attribution); } catch (error) { console.error('Family signup referral event could not be recorded', error); }
  return { ...(await issueFamilyPortalSession(email, user.id)), returnPath: challenge.returnPath ?? '/' };
}

async function issueFamilyPortalSession(email: string, clerkUserId?: string) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const sessionToken = [...raw].map(byte => byte.toString(16).padStart(2, '0')).join('');
  await zite.parentPortalSessions.create({ record: {
    sessionLabel: `Clerk family portal · ${email}`, tokenHash: await tokenHash(sessionToken), moodleUsername: '', familyEmail: email,
    clerkUserId: clerkUserId ?? '', expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false,
  } });
  return { sessionToken, email };
}
