import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const recordStaffAccess = publicFn({
  method: 'POST',
  description: 'Records a staff member opening the dashboard',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken, true);
    await zite.auditLogs.create({ record: { action: 'Staff dashboard access', category: 'Access', entityType: 'Staff session', entityId: staff.id, details: 'Dashboard loaded', actor: null, actorEmail: staff.email } });
    return { success: true };
  });
