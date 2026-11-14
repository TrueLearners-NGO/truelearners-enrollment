import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Shows the administrator whether Moodle provisioning is configured',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ configured: z.boolean(), siteUrl: z.string() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can view Moodle setup.');
    return { configured: Boolean(process.env.ZITE_MOODLE_REST_TOKEN), siteUrl: 'https://truelearners.org' };
  },
});
