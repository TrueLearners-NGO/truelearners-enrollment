import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { BOOTSTRAP_ADMIN_EMAIL } from '../lib/entraConfig';
import { ids, requireAdmin, withEntraToken } from '../lib/staffAccess';

const schema = withEntraToken(z.object({ email: z.string().trim().email(), role: z.enum(['Admin', 'Teacher']), accessStatus: z.enum(['Active', 'Revoked']), courseIds: z.array(z.string()).max(100) }));
export default createEndpoint({
  description: 'Adds or updates an Entra staff role and teacher course assignments',
  inputSchema: schema,
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const admin = await requireAdmin(input.entraToken);
    const email = input.email.trim().toLowerCase();
    if (email === BOOTSTRAP_ADMIN_EMAIL && (input.role !== 'Admin' || input.accessStatus !== 'Active')) throw new Error('The initial administrator account cannot be demoted or revoked.');
    const courses = await zite.courses.findAll({ limit: 100 });
    const validCourseIds = new Set(courses.records.map(course => course.id));
    if (input.courseIds.some(id => !validCourseIds.has(id))) throw new Error('One or more selected courses no longer exist. Refresh and try again.');
    if (input.role === 'Admin' && input.courseIds.length) throw new Error('Administrators have access to all courses; remove individual course assignments.');
    const existingRows = await zite.staffAccess.findAll({ limit: 2000 });
    const matching = existingRows.records.filter(row => row.email?.trim().toLowerCase() === email);
    if (matching.length > 1) throw new Error('Duplicate staff records exist for this email. Resolve them before saving.');
    const existing = matching[0];
    const record = { email, entraObjectId: existing?.entraObjectId ?? null, role: input.role, accessStatus: input.accessStatus, courseAssignments: input.role === 'Teacher' ? input.courseIds : [], addedByEmail: existing?.addedByEmail ?? admin.email };
    if (existing) await zite.staffAccess.update({ id: existing.id, record });
    else await zite.staffAccess.create({ record });
    await zite.auditLogs.create({ record: { action: existing ? 'Updated staff role' : 'Added staff access', category: 'Access', entityType: 'Staff access', entityId: existing?.id ?? email, details: `${email} · ${input.role} · ${input.accessStatus} · ${ids(record.courseAssignments).length} course(s)`, actor: null, actorEmail: admin.email } });
    return { success: true };
  },
});
