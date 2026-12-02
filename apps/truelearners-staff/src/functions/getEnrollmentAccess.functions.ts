import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const getEnrollmentAccess = publicFn({
  method: 'POST',
  description: 'Lists family access approvals and accounts in the Enrollment app',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }): Promise<any> => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can manage Enrollment access.');
    const [access, users] = await Promise.all([
      zite.enrollmentAccess.findAll({ sort: [{ field: 'updatedAt', direction: 'desc' }], limit: 2000 }),
      zite.auth.findAllUsers({ appIds: ['tgrpnysk3g'], sort: [{ field: 'email', direction: 'asc' }], limit: 2000 }),
    ]);
    return {
      access: access.records,
      users: users.records.map(user => ({ id: user.id, name: user.name || user.email, email: user.email })),
    };
  });
