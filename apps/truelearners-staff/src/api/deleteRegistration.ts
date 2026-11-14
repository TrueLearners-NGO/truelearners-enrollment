import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, ids , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Deletes a family registration, its learners, and attendance marks',
  inputSchema: withEntraToken(z.object({ enrollmentId: z.string().min(1) })),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = z.object({ enrollmentId: z.string().min(1) }).parse(input);
    const enrollment = await zite.enrollments.findOne({ id: data.enrollmentId });
    if (!enrollment) throw new Error('Registration not found.');
    const [learners, attendance] = await Promise.all([zite.learners.findAll({ limit: 2000 }), zite.attendance.findAll({ limit: 2000 })]);
    const childRows = learners.records.filter(row => ids(row.enrollment).includes(data.enrollmentId));
    const childIds = new Set(childRows.map(row => row.id));
    const marks = attendance.records.filter(row => ids(row.learner).some(id => childIds.has(id)));
    await zite.auditLogs.create({ record: { action: 'Deleted family registration', category: 'Application', entityType: 'Enrollment', entityId: data.enrollmentId, details: `${enrollment.guardianName ?? 'Family'} · ${childRows.length} learner(s)`, actor: null, actorEmail: staff.email } });
    await Promise.all([...marks.map(row => zite.attendance.delete({ id: row.id })), ...childRows.map(row => zite.learners.delete({ id: row.id }))]);
    await zite.enrollments.delete({ id: data.enrollmentId });
    return { success: true };
  },
});
