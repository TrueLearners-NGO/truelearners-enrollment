import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const getMoodleSetupStatus = publicFn({
  method: 'POST',
  description: 'Shows the administrator whether Moodle provisioning is configured',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can view Moodle setup.');
    return { configured: Boolean(process.env.ZITE_MOODLE_REST_TOKEN), siteUrl: 'https://truelearners.org' };
  });
