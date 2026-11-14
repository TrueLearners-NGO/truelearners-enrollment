import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Records a staff member opening the dashboard',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken, true);
    await zite.auditLogs.create({ record: { action: 'Staff dashboard access', category: 'Access', entityType: 'Staff session', entityId: staff.id, details: 'Dashboard loaded', actor: null, actorEmail: staff.email } });
    return { success: true };
  },
});
