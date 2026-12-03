import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';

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
    await zite.parentPortalSessions.create({ record: { sessionLabel: `Clerk family portal · ${email}`, tokenHash, moodleUsername: '', familyEmail: email, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken, email, name: profile.name ?? email };
  });
