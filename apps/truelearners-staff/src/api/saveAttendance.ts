import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, ids , withEntraToken} from '../lib/staffAccess';

const inputSchema = withEntraToken(z.object({ courseId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), entries: z.array(z.object({ learnerId: z.string(), status: z.enum(['Present', 'Absent', 'Late', 'Excused', 'Parent reported']) })).max(500) }));
export default createEndpoint({
  description: 'Saves attendance for assigned course learners',
  inputSchema,
  outputSchema: z.object({ saved: z.number() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken, true);
    const data = inputSchema.parse(input);
    const course = await zite.courses.findOne({ id: data.courseId });
    if (!course || (!staff.isAdmin && !staff.assignedCourseIds.includes(data.courseId))) throw new Error('You can only save attendance for courses assigned to you.');
    const [learnerResult, enrollments] = await Promise.all([zite.learners.findAll({ limit: 2000 }), zite.enrollments.findAll({ limit: 2000 })]);
    const activeEnrollmentIds = new Set(enrollments.records.filter(row => row.status !== 'Cancelled').map(row => row.id));
    const valid = new Set(learnerResult.records.filter(l => ids(l.course).includes(data.courseId) && ids(l.enrollment).some(id => activeEnrollmentIds.has(id))).map(l => l.id));
    if (data.entries.some(row => !valid.has(row.learnerId))) throw new Error('The roster changed. Reload the course before saving attendance.');
    const prior = await zite.attendance.findAll({ limit: 2000 });
    const priorByKey = new Map(prior.records.map(row => [row.attendanceRecord, row]));
    const records = data.entries.map(row => { const key = `${data.date}|${data.courseId}|${row.learnerId}`; const previous = priorByKey.get(key); return { attendanceRecord: key, classDate: data.date, learner: row.learnerId, course: data.courseId, status: row.status, markedBy: null, markedByEmail: staff.email, note: row.status === 'Parent reported' ? previous?.note ?? null : null, reportedByEmail: row.status === 'Parent reported' ? previous?.reportedByEmail ?? null : null }; });
    const priorStatusByKey = new Map(prior.records.map(row => [row.attendanceRecord, row.status ?? '']));
    const changed = records.filter(row => priorStatusByKey.get(row.attendanceRecord) !== row.status);
    if (records.length) await zite.attendance.bulkCreate({ records, matchOn: ['attendanceRecord'] });
    if (changed.length) {
      const learnerNames = new Map(learnerResult.records.map(row => [row.id, row.learnerName ?? row.id]));
      const summary = changed.map(row => `${learnerNames.get(row.learner as string) ?? row.learner}: ${priorStatusByKey.get(row.attendanceRecord) || 'Unmarked'} → ${row.status}`).join('\\n');
      await zite.auditLogs.create({ record: { action: 'Saved attendance changes', category: 'Attendance', entityType: 'Course attendance', entityId: data.courseId, details: `${data.date}\\n${summary}`, actor: null, actorEmail: staff.email } });
    }
    return { saved: records.length };
  },
});
