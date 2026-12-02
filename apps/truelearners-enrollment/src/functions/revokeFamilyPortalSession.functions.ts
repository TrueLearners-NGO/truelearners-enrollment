import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { tokenHash } from '../lib/portalAccess';

export const revokeFamilyPortalSession = publicFn({ method: 'POST', description: 'Revokes the current family portal session when a family signs out' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: await tokenHash(data.sessionToken) } });
    if (session) await zite.parentPortalSessions.update({ id: session.id, record: { revoked: true } });
  });
