import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Lists recent staff access and administrative change history',
  inputSchema: z.object({}),
  outputSchema: z.object({ logs: z.array(z.any()) }),
  execute: async ({ context }) => {
    const staff = requireStaff(context);
    if (!staff.isAdmin) throw new Error('Only the TrueLearners administrator can review audit history.');
    const result = await zite.auditLogs.findAll({ sort: [{ field: 'occurredAt', direction: 'desc' }], limit: 500 });
    const users = await zite.auth.findAllUsers({ appIds: ['jzg8fs2mcw'], limit: 500 });
    const names = new Map(users.records.map(user => [user.id, user.name || user.email]));
    return { logs: result.records.map(row => { const actorId = Array.isArray(row.actor) ? row.actor[0] : row.actor; return { ...row, actorName: names.get(actorId ?? '') || 'Staff member' }; }) };
  },
});
