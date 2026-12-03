import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { sendTransactionalEmail } from '../lib/email.server';
import { recordReferralEvent } from '../lib/referralEvents.server';
import type { ReferralAttribution } from '../lib/referral';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';
const attributionSchema = z.object({
  referralSource: z.string().trim().max(180).optional().default('Direct'),
  referrerHost: z.string().trim().max(255).optional().default(''),
  landingPath: z.string().trim().max(300).optional().default('/'),
  utmSource: z.string().trim().max(180).optional().default(''),
  utmMedium: z.string().trim().max(180).optional().default(''),
  utmCampaign: z.string().trim().max(180).optional().default(''),
});
const identitySchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(320).transform(value => value.toLowerCase()),
  username: z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/).transform(value => value.toLowerCase()),
});
const returnPathSchema = z.string().trim().max(400).optional().default('/').refine(path => path.startsWith('/') && !path.startsWith('//') && !path.includes('\\'), 'Return path must stay within this app.');
const signupTokenHash = async (token: string) => hash(`opportunities-signup:${token}`);
const codeHash = async (email: string, code: string) => hash(`${email}:${code}`);
async function hash(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const startOpportunitiesSignup = publicFn({ method: 'POST', description: 'Sends an Opportunities applicant a verification code and one-time account creation link' })
  .validator(identitySchema.merge(attributionSchema).extend({ returnPath: returnPathSchema }))
  .handler(async ({ data }) => {
    const { records } = await zite.signupVerifications.findAll({ filters: { email: data.email }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 30 });
    const own = records.filter(row => row.appScope === 'Opportunities ATS');
    if (own[0]?.createdAt && Date.now() - Date.parse(own[0].createdAt) < 60_000) throw new ZiteError('RATE_LIMITED', 'Please wait a minute before requesting another code or link.');
    await Promise.all(own.filter(row => !row.used).map(row => zite.signupVerifications.update({ id: row.id, record: { used: true } })));
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const challenge = await zite.signupVerifications.create({ record: {
      email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName,
      codeHash: await codeHash(data.email, code), magicLinkTokenHash: await signupTokenHash(token),
      appScope: 'Opportunities ATS', returnPath: data.returnPath, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), attempts: 0, used: false,
      referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath,
      utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign,
    } });
    const linkUrl = new URL('/sign-up-return', process.env.ZITE_APP_URL);
    linkUrl.searchParams.set('token', token);
    const link = linkUrl.toString();
    try {
      await sendTransactionalEmail({
        to: data.email, subject: 'Verify your TrueLearners Opportunities account', fromName: 'TrueLearners Opportunities',
        logo: { url: LOGO, width: 160, height: 50 }, lang: 'en',
        text: `Your verification code is ${code}. It expires in 10 minutes.\n\nOr open this secure link to continue without typing the code: ${link}\n\nIf you did not request this, ignore this email.`,
        html: `<p style="margin:0 0 16px;">Use this six-digit code to verify your email and create your applicant account:</p><p style="margin:0 0 20px;font-size:28px;font-weight:700;letter-spacing:8px;">${code}</p><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td bgcolor="#3697FD" style="border-radius:8px;background-color:#3697FD;"><a href="${link}" style="display:inline-block;padding:13px 20px;color:#ffffff;text-decoration:none;font-weight:700;">Verify and continue</a></td></tr></table><p style="margin:0 0 8px;font-size:13px;">The code and link expire in 10 minutes. The link works once and returns you to the opportunity you were viewing.</p><p style="margin:0;font-size:13px;">If you did not request this, you can ignore the email.</p>`,
      });
    } catch (error) {
      await zite.signupVerifications.update({ id: challenge.id, record: { used: true, magicLinkTokenHash: null } });
      console.error('Opportunities signup verification email failed', error);
      throw new ZiteError('BAD_REQUEST', 'We could not send a verification email right now. Please try again shortly.');
    }
    return { email: data.email };
  });

const completionSchema = z.object({ password: z.string().min(8).max(256) });
export const completeOpportunitiesSignup = publicFn({ method: 'POST', description: 'Verifies an Opportunities signup code and creates the applicant account in Clerk' })
  .validator(identitySchema.merge(completionSchema).extend({ code: z.string().regex(/^[0-9]{6}$/) }))
  .handler(async ({ data }) => {
    const challenge = await zite.signupVerifications.findOne({ filters: { email: data.email, username: data.username, firstName: data.firstName, lastName: data.lastName, appScope: 'Opportunities ATS', used: false } });
    if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now()) {
      if (challenge) await zite.signupVerifications.update({ id: challenge.id, record: { used: true } });
      throw new ZiteError('BAD_REQUEST', 'That code expired. Request a new verification email.');
    }
    const attempts = Number(challenge.attempts ?? 0);
    if (attempts >= 5) throw new ZiteError('RATE_LIMITED', 'Too many attempts. Request a new verification email.');
    if (await codeHash(data.email, data.code) !== challenge.codeHash) {
      const next = attempts + 1;
      await zite.signupVerifications.update({ id: challenge.id, record: { attempts: next, used: next >= 5 } });
      throw new ZiteError('BAD_REQUEST', next >= 5 ? 'Too many incorrect attempts. Request a new code.' : 'That code is incorrect. Check it and try again.');
    }
    return createApplicantAccount(challenge, data.password);
  });

export const completeOpportunitiesSignupWithMagicLink = publicFn({ method: 'POST', description: 'Uses a one-time Opportunities signup email link to create the verified applicant account' })
  .validator(z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(8).max(256) }))
  .handler(async ({ data }) => {
    const challenge = await zite.signupVerifications.findOne({ filters: { magicLinkTokenHash: await signupTokenHash(data.token), appScope: 'Opportunities ATS', used: false } });
    if (!challenge || !challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now()) throw new ZiteError('BAD_REQUEST', 'This verification link has expired or was already used. Request a new email.');
    return createApplicantAccount(challenge, data.password);
  });

async function createApplicantAccount(challenge: { id: string; email?: string; username?: string; firstName?: string; lastName?: string; returnPath?: string; referralSource?: string; referrerHost?: string; landingPath?: string; utmSource?: string; utmMedium?: string; utmCampaign?: string }, password: string) {
  const email = (challenge.email ?? '').trim().toLowerCase();
  if (!email || !challenge.username || !challenge.firstName || !challenge.lastName) throw new ZiteError('BAD_REQUEST', 'This signup request is incomplete. Start again to continue.');
  let response: Response;
  try {
    response = await fetch('https://api.clerk.com/v1/users', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.ZITE_FAMILY_PORTAL_CLERK_SECRET_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email_address: [email], username: challenge.username, first_name: challenge.firstName, last_name: challenge.lastName, password }),
    });
  } catch (error) {
    console.error('Opportunities Clerk account creation request failed', error);
    throw new ZiteError('BAD_REQUEST', 'Account creation is temporarily unavailable. Please try again.');
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { errors?: { code?: string; message?: string; long_message?: string }[] } | null;
    const errors = result?.errors ?? [];
    const codes = errors.map(item => item.code ?? '');
    console.error('Opportunities Clerk signup rejected', response.status, errors.map(({ code, message }) => ({ code, message })));
    if (codes.some(code => /identifier_exists|form_identifier_exists/.test(code))) throw new ZiteError('CONFLICT', 'A TrueLearners account already uses this email. Choose “Sign in” instead.');
    if (codes.some(code => /username_exists|form_username_exists/.test(code))) throw new ZiteError('CONFLICT', 'That username is already taken. Go back and choose another.');
    if (codes.some(code => /password_too_common|password_too_weak|password_not_strong|password_pwned/.test(code))) throw new ZiteError('BAD_REQUEST', 'Choose a stronger password that you have not used elsewhere.');
    if (codes.some(code => /password_too_short/.test(code))) throw new ZiteError('BAD_REQUEST', 'Your password must be at least 8 characters.');
    const detail = errors.map(item => item.long_message || item.message).find(Boolean);
    throw new ZiteError({ code: 'BAD_REQUEST', message: `Clerk rejected Opportunities signup (${codes.join(', ') || response.status}). ${detail ?? ''}`, userFacingMessage: detail ? `Clerk could not create your account: ${detail}` : 'Clerk could not create your account. Check your details or sign in if you already have an account.' });
  }
  const clerkUser = await response.json() as { id?: string; image_url?: string };
  if (!clerkUser.id) throw new ZiteError('BAD_REQUEST', 'Clerk did not confirm the new account. Please try again.');
  const fullName = `${challenge.firstName} ${challenge.lastName}`.trim();
  const existing = await zite.applicants.findOne({ filters: { email } });
  const applicantId = existing
    ? (await zite.applicants.update({ id: existing.id, record: { fullName, email, clerkUserId: clerkUser.id, profileImageUrl: clerkUser.image_url ?? null } }), existing.id)
    : (await zite.applicants.create({ record: { fullName, email, clerkUserId: clerkUser.id, phone: null, profileImageUrl: clerkUser.image_url ?? null } })).id;
  const sessionToken = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  await zite.applicantSessions.create({ record: { sessionLabel: `Clerk signup · ${email}`, tokenHash: await hash(sessionToken), applicant: applicantId, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
  await zite.signupVerifications.update({ id: challenge.id, record: { used: true, magicLinkTokenHash: null } });
  const attribution: ReferralAttribution = {
    referralSource: challenge.referralSource ?? 'Direct', referrerHost: challenge.referrerHost ?? '', landingPath: challenge.landingPath ?? '/',
    utmSource: challenge.utmSource ?? '', utmMedium: challenge.utmMedium ?? '', utmCampaign: challenge.utmCampaign ?? '',
  };
  try { await recordReferralEvent('Opportunities ATS', 'Applicant Signup', attribution); } catch (error) { console.error('Opportunities signup referral event could not be recorded', error); }
  return { sessionToken, identity: { name: fullName, email, profileImageUrl: clerkUser.image_url ?? '', provider: 'clerk' as const }, returnPath: challenge.returnPath ?? '/' };
}
