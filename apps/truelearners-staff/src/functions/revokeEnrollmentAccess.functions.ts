import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const revokeEnrollmentAccess = publicFn({
  method: 'POST',
  description: 'Revokes a family email approval for Enrollment app sign-in',
})
  .validator(withEntraToken(z.object({ email: z.string().email(), guardianName: z.string().optional() })))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can manage Enrollment access.');
    const email = input.email.trim().toLowerCase();
    const access = await zite.enrollmentAccess.findOne({ filters: { familyEmail: email } });
    const saved = access
      ? await zite.enrollmentAccess.update({ id: access.id, record: { accessStatus: 'Revoked', grantedBy: null, grantedByEmail: staff.email } })
      : await zite.enrollmentAccess.create({ record: { familyEmail: email, guardianName: input.guardianName?.trim() || null, accessStatus: 'Revoked', adminNotes: null, grantedBy: null, grantedByEmail: staff.email } });
    await zite.auditLogs.create({ record: { action: 'Family access revoked', category: 'Access', entityType: 'Enrollment access', entityId: access?.id ?? saved.id, details: `${email} · revoked from Enrollment sign-in`, actor: null, actorEmail: staff.email } });
    return { success: true };
  });
