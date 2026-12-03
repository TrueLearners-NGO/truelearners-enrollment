import { z } from 'zod/v3';
import { signedInFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { tokenHash, syncExistingMoodleAccount } from '../lib/portalAccess';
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

export const createFamilyPortalSession = signedInFn({
  method: 'POST',
  description: 'Creates a secure family portal session after Google sign-in',
})
  .validator(z.object({ familySignup: z.boolean().optional().default(false) }).merge(attributionSchema))
  .handler(async ({ context, data }) => {
    const email = context.user.email.trim().toLowerCase();
    try { await syncExistingMoodleAccount(email); } catch (error) { console.error('Family Portal Moodle account match failed', error instanceof Error ? error.message : 'Unknown Moodle error'); }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    await zite.parentPortalSessions.create({
      record: {
        sessionLabel: `Google family portal · ${email}`,
        tokenHash: await tokenHash(sessionToken),
        moodleUsername: '',
        familyEmail: email,
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        revoked: false,
      },
    });
    if (data.familySignup) {
      const attribution: ReferralAttribution = { referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath, utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign };
      try { await recordReferralEvent('Family Portal', 'Family Signup', attribution); } catch (error) { console.error('Google family signup referral event could not be recorded', error); }
    }
    return { sessionToken, email };
  });
