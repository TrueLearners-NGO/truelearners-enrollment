import { z } from 'zod/v3';
import { signedInFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { recordReferralEvent } from '../lib/referralEvents.server';
import type { ReferralAttribution } from '../lib/referral';

const attributionSchema = z.object({
  referralSource: z.string().trim().max(180).optional().default('Direct'),
  referrerHost: z.string().trim().max(255).optional().default(''),
  landingPath: z.string().trim().max(300).optional().default('/'),
  utmSource: z.string().trim().max(180).optional().default(''),
  utmMedium: z.string().trim().max(180).optional().default(''),
  utmCampaign: z.string().trim().max(180).optional().default(''),
});

export const createGoogleApplicantSession = signedInFn({ method: 'POST', description: 'Creates a secure applicant session for a signed-in Google account' })
  .validator(attributionSchema)
  .handler(async ({ context, data }) => {
    const email = context.user.email?.trim().toLowerCase();
    if (!email) throw new ZiteError('UNAUTHORIZED', 'Google did not provide an email address for this account.');
    const { records } = await zite.applicants.findAll({ filters: { email }, limit: 10 });
    const existing = records[0];
    const fullName = context.user.name?.trim() || email;
    const profileImageUrl = existing?.profileImageUrl || context.user.image || null;
    const applicantId = existing
      ? (await zite.applicants.update({ id: existing.id, record: { email, fullName, profileImageUrl } }), existing.id)
      : (await zite.applicants.create({ record: { email, fullName, phone: null, profileImageUrl } })).id;
    if (!existing) {
      const attribution: ReferralAttribution = { referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath, utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign };
      try { await recordReferralEvent('Opportunities ATS', 'Applicant Signup', attribution); } catch (error) { console.error('Google applicant signup referral event could not be recorded', error); }
    }
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    await zite.applicantSessions.create({ record: { sessionLabel: `Google · ${email}`, tokenHash, applicant: applicantId, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken: token, name: fullName, email, profileImageUrl: context.user.image ?? '', provider: 'google' as const };
  });
