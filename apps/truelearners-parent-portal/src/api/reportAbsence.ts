import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { ids, requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const schema = z.object({ sessionToken: z.string().optional(), learnerId: z.string().min(1), courseId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().min(2).max(500) });
export default createEndpoint({ description: 'Reports a future absence for a student enrolled in a family course', inputSchema: schema, outputSchema: z.object({ success: z.boolean() }), execute: async ({ input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken); const learner = family.learners.find(row => row.id === data.learnerId);
  if (!learner || !ids(learner.course).includes(data.courseId)) throw new Error('That course is not connected to this student.');
  if (data.date < new Date().toISOString().slice(0, 10)) throw new Error('Choose today or a future class date.');
  const attendanceRecord = `${data.date}|${data.courseId}|${learner.id}`;
  try {
    const existing = await zite.attendance.findOne({ filters: { attendanceRecord } });
    if (existing && existing.status !== 'Parent reported') throw new Error('Attendance has already been marked for that date. Contact the teacher if it needs to change.');
    const record = { attendanceRecord, classDate: data.date, learner: learner.id, course: data.courseId, status: 'Parent reported', markedBy: null, markedByEmail: family.familyEmail, note: data.reason, reportedByEmail: family.familyEmail };
    if (existing) await zite.attendance.update({ id: existing.id, record }); else await zite.attendance.create({ record });
    await zite.auditLogs.create({ record: { action: 'Parent reported an upcoming absence', category: 'Attendance', entityType: 'Attendance', entityId: existing?.id ?? attendanceRecord, details: `${learner.learnerName ?? ''} · ${data.date} · ${data.reason}`, actor: null, actorEmail: family.familyEmail } });
    return { success: true };
  } catch (error) { await reportIssue({ title: 'Parent absence report could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Absence report save failed.', learnerId: learner.id }); throw error instanceof Error ? error : new Error('Absence report could not be saved.'); }
} });
