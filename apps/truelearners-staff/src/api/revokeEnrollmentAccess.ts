import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Revokes a family email approval for Enrollment app sign-in',
  inputSchema: z.object({ email: z.string().email(), guardianName: z.string().optional() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const staff = requireStaff(context);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can manage Enrollment access.');
    const email = input.email.trim().toLowerCase();
    const access = await zite.enrollmentAccess.findOne({ filters: { familyEmail: email } });
    const saved = access
      ? await zite.enrollmentAccess.update({ id: access.id, record: { accessStatus: 'Revoked', grantedBy: staff.id } })
      : await zite.enrollmentAccess.create({ record: { familyEmail: email, guardianName: input.guardianName?.trim() || null, accessStatus: 'Revoked', adminNotes: null, grantedBy: staff.id } });
    await zite.auditLogs.create({ record: { action: 'Family access revoked', category: 'Access', entityType: 'Enrollment access', entityId: access?.id ?? saved.id, details: `${email} · revoked from Enrollment sign-in`, actor: staff.id } });
    return { success: true };
  },
});
