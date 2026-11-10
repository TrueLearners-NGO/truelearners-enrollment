import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Shows the administrator whether Moodle provisioning is configured',
  inputSchema: z.object({}),
  outputSchema: z.object({ configured: z.boolean(), siteUrl: z.string() }),
  execute: async ({ context }) => {
    const staff = requireStaff(context);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can view Moodle setup.');
    return { configured: Boolean(process.env.ZITE_MOODLE_REST_TOKEN), siteUrl: 'https://truelearners.org' };
  },
});
