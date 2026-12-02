import { z } from 'zod/v3';
import { signedInFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireFamily, tokenHash } from '../lib/portalAccess';

export const createFamilyPortalSession = signedInFn({
  method: 'POST',
  description: 'Creates a secure family portal session after Zite sign-in',
})
  .validator(z.object({}))
  .handler(async ({ context }) => {
    const email = context.user.email.trim().toLowerCase();
    const family = await requireFamily(email);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    await zite.parentPortalSessions.create({
      record: {
        sessionLabel: `Zite family portal · ${email}`,
        tokenHash: await tokenHash(sessionToken),
        moodleUsername: '',
        familyEmail: family.familyEmail,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        revoked: false,
      },
    });
    return { sessionToken };
  });
