import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Lists family access approvals and accounts in the Enrollment app',
  inputSchema: z.object({}),
  outputSchema: z.object({ access: z.array(z.any()), users: z.array(z.object({ id: z.string(), name: z.string(), email: z.string() })) }),
  execute: async ({ context }) => {
    const staff = requireStaff(context);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can manage Enrollment access.');
    const [access, users] = await Promise.all([
      zite.enrollmentAccess.findAll({ sort: [{ field: 'updatedAt', direction: 'desc' }], limit: 2000 }),
      zite.auth.findAllUsers({ appIds: ['tgrpnysk3g'], sort: [{ field: 'email', direction: 'asc' }], limit: 2000 }),
    ]);
    return {
      access: access.records,
      users: users.records.map(user => ({ id: user.id, name: user.name || user.email, email: user.email })),
    };
  },
});
