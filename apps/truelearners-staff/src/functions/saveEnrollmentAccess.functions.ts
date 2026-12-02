import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const saveEnrollmentAccess = publicFn({
  method: 'POST',
  description: 'Approves a family email for optional sign-in to the Enrollment app',
})
  .validator(withEntraToken(z.object({ email: z.string().email(), guardianName: z.string().trim().min(1), notes: z.string().optional() })))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can manage Enrollment access.');
    const email = input.email.trim().toLowerCase();
    const existing = await zite.enrollmentAccess.findOne({ filters: { familyEmail: email } });
    const record = { familyEmail: email, guardianName: input.guardianName.trim(), accessStatus: 'Active', adminNotes: input.notes?.trim() || null, grantedBy: null, grantedByEmail: staff.email };
    const saved = existing
      ? await zite.enrollmentAccess.update({ id: existing.id, record })
      : await zite.enrollmentAccess.create({ record });
    await zite.auditLogs.create({ record: { action: existing?.accessStatus === 'Revoked' ? 'Family access restored' : 'Family access approved', category: 'Access', entityType: 'Enrollment access', entityId: existing?.id ?? saved.id, details: `${email} · approved for Enrollment sign-in`, actor: null, actorEmail: staff.email } });
    return { success: true };
  });
