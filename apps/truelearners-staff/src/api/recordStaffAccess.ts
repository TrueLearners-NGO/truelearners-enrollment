import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Records a staff member opening the dashboard',
  inputSchema: z.object({}),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ context }) => {
    const staff = requireStaff(context);
    await zite.auditLogs.create({ record: { action: 'Staff dashboard access', category: 'Access', entityType: 'Staff session', entityId: staff.id, details: 'Dashboard loaded', actor: staff.id } });
    return { success: true };
  },
});
