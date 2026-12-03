import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { getApplicantSession } from '../lib/clerk.server';
import { recordReferralEvent } from '../lib/referralEvents.server';
import type { ReferralAttribution } from '../lib/referral';

const ISSUER = 'https://clerk.truelearners.org';
const attributionSchema = z.object({
  referralSource: z.string().trim().max(180).optional().default('Direct'),
  referrerHost: z.string().trim().max(255).optional().default(''),
  landingPath: z.string().trim().max(300).optional().default('/'),
  utmSource: z.string().trim().max(180).optional().default(''),
  utmMedium: z.string().trim().max(180).optional().default(''),
  utmCampaign: z.string().trim().max(180).optional().default(''),
});
const redirectUriSchema = z.string().url().refine(value => {
  try { return new URL(value).origin === new URL(process.env.ZITE_APP_URL).origin; } catch { return false; }
}, 'Redirect must stay on this app’s domain.');

export const getOpportunitiesClerkConfig = publicFn({ method: 'GET', description: 'Returns the public sign-in settings for the Opportunities Clerk application' })
  .handler(async () => {
    const response = await fetch(`${ISSUER}/.well-known/openid-configuration`);
    if (!response.ok) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is not available right now.');
    const metadata = await response.json() as { authorization_endpoint?: string };
    if (!metadata.authorization_endpoint) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is not configured yet.');
    return { clientId: process.env.ZITE_OPPORTUNITIES_CLERK_CLIENT_ID, issuer: ISSUER, authorizationEndpoint: metadata.authorization_endpoint };
  });

export const exchangeOpportunitiesClerkCode = publicFn({ method: 'POST', description: 'Exchanges an Opportunities Clerk sign-in code for a secure applicant session' })
  .validator(z.object({ code: z.string().min(1).max(4000), verifier: z.string().min(43).max(128), redirectUri: redirectUriSchema }).merge(attributionSchema))
  .handler(async ({ data }) => {
    const configResponse = await fetch(`${ISSUER}/.well-known/openid-configuration`);
    if (!configResponse.ok) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is temporarily unavailable. Please try again.');
    const metadata = await configResponse.json() as { token_endpoint?: string; userinfo_endpoint?: string };
    if (!metadata.token_endpoint || !metadata.userinfo_endpoint) throw new ZiteError('UNAUTHORIZED', 'TrueLearners sign-in is not configured yet.');
    const tokenResponse = await fetch(metadata.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: data.code, redirect_uri: data.redirectUri, client_id: process.env.ZITE_OPPORTUNITIES_CLERK_CLIENT_ID, client_secret: process.env.ZITE_OPPORTUNITIES_CLERK_CLIENT_SECRET, code_verifier: data.verifier }) });
    if (!tokenResponse.ok) { console.error('Clerk code exchange failed', tokenResponse.status); throw new ZiteError('UNAUTHORIZED', 'We could not complete sign-in. Close this window and try again.'); }
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokens.access_token) throw new ZiteError('UNAUTHORIZED', 'TrueLearners did not complete sign-in. Please try again.');
    const profileResponse = await fetch(metadata.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}` } });
    if (!profileResponse.ok) throw new ZiteError('UNAUTHORIZED', 'We could not confirm your TrueLearners account. Please sign in again.');
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string; given_name?: string; family_name?: string; picture?: string };
    const email = profile.email?.trim().toLowerCase();
    if (!profile.sub || !email || profile.email_verified !== true) throw new ZiteError('UNAUTHORIZED', 'Use a verified email address on your TrueLearners account.');
    const { records } = await zite.applicants.findAll({ limit: 2000 });
    let applicant = records.find(row => row.clerkUserId === profile.sub) ?? records.find(row => row.email?.trim().toLowerCase() === email);
    const newApplicant = !applicant;
    const fullName = profile.name?.trim() || [profile.given_name, profile.family_name].filter(Boolean).join(' ') || email;
    const profileImageUrl = profile.picture?.startsWith('https://') ? profile.picture : null;
    if (applicant) await zite.applicants.update({ id: applicant.id, record: { clerkUserId: profile.sub, email, fullName, profileImageUrl } });
    else applicant = await zite.applicants.create({ record: { clerkUserId: profile.sub, email, fullName, phone: null, profileImageUrl } });
    if (newApplicant) {
      const attribution: ReferralAttribution = { referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath, utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign };
      try { await recordReferralEvent('Opportunities ATS', 'Applicant Signup', attribution); } catch (error) { console.error('Clerk applicant signup referral event could not be recorded', error); }
    }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionToken));
    const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    await zite.applicantSessions.create({ record: { sessionLabel: `Clerk · ${email}`, tokenHash, applicant: applicant.id, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken, name: fullName, email, profileImageUrl, provider: 'clerk' as const };
  });

export const getOpportunitiesApplicant = publicFn({ method: 'POST', description: 'Checks the current TrueLearners applicant session' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const applicant = await getApplicantSession(data.sessionToken);
    return { name: applicant.fullName ?? '', email: applicant.email ?? '', profileImageUrl: applicant.profileImageUrl ?? '', provider: applicant.clerkUserId ? 'clerk' as const : 'google' as const };
  });

export const refreshOpportunitiesClerkProfile = publicFn({ method: 'POST', description: 'Refreshes the applicant name and profile photo from their TrueLearners account' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const applicant = await getApplicantSession(data.sessionToken);
    if (!applicant.clerkUserId) return { name: applicant.fullName ?? '', email: applicant.email ?? '', profileImageUrl: applicant.profileImageUrl ?? '', provider: 'google' as const };
    const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(applicant.clerkUserId)}`, { headers: { authorization: `Bearer ${process.env.ZITE_FAMILY_PORTAL_CLERK_SECRET_KEY}` } });
    if (!response.ok) { console.error('Clerk profile refresh failed', response.status); throw new ZiteError('BAD_REQUEST', 'Your TrueLearners profile could not be refreshed. Try again shortly.'); }
    const user = await response.json() as { id?: string; first_name?: string | null; last_name?: string | null; image_url?: string | null; primary_email_address_id?: string | null; email_addresses?: { id: string; email_address: string; verification?: { status?: string } }[] };
    if (user.id !== applicant.clerkUserId) throw new ZiteError('UNAUTHORIZED', 'This TrueLearners profile could not be verified. Please sign in again.');
    const primaryEmail = user.email_addresses?.find(item => item.id === user.primary_email_address_id);
    const email = primaryEmail?.verification?.status === 'verified' ? primaryEmail.email_address.trim().toLowerCase() : applicant.email ?? '';
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || applicant.fullName || email;
    const profileImageUrl = user.image_url?.startsWith('https://') ? user.image_url : null;
    await zite.applicants.update({ id: applicant.id, record: { fullName: name, email, profileImageUrl } });
    return { name, email, profileImageUrl: profileImageUrl ?? '', provider: 'clerk' as const };
  });

export const signOutOpportunitiesApplicant = publicFn({ method: 'POST', description: 'Revokes the current TrueLearners applicant session' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    await getApplicantSession(data.sessionToken);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data.sessionToken));
    const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const session = await zite.applicantSessions.findOne({ filters: { tokenHash } });
    if (session) await zite.applicantSessions.update({ id: session.id, record: { revoked: true } });
  });
