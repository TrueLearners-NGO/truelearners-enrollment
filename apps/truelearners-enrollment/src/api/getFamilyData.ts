import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { ids, requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';

const firstName = (email?: string) => {
  const name = email?.split('@')[0]?.split(/[._-]/)[0] ?? '';
  return name ? name[0].toUpperCase() + name.slice(1) : 'Teacher';
};

export default createEndpoint({
  description: 'Loads the signed-in family dashboard, student records, attendance and conversations',
  inputSchema: z.object({ sessionToken: z.string().optional() }),
  outputSchema: z.object({ family: z.any(), students: z.array(z.any()), courses: z.array(z.any()), attendance: z.array(z.any()), announcements: z.array(z.any()), conversations: z.array(z.any()), recipients: z.array(z.any()) }),
  execute: async ({ input, context }) => {
    try {
      const family = await requirePortalIdentity(context.user, input.sessionToken);
      const studentIds = family.learners.map(row => row.id);
      const courseIds = [...new Set(family.learners.flatMap(row => ids(row.course)))];
      const [coursesResult, staffResult, messagesResult, repliesResult, announcementsResult, attendanceResult] = await Promise.all([
        zite.courses.findAll({ limit: 2000 }),
        zite.staffAccess.findAll({ limit: 2000 }),
        zite.parentMessages.findAll({ sort: [{ field: 'sentAt', direction: 'desc' }], limit: 2000 }),
        zite.messageReplies.findAll({ limit: 2000 }),
        zite.sentMessages.findAll({ sort: [{ field: 'sentAt', direction: 'desc' }], limit: 100 }),
        zite.sql({ query: 'SELECT a.id, a."attendanceRecord", a."classDate", a."status", a."note", al."learnersId" AS "learnerId", ac."coursesId" AS "courseId" FROM "Attendance" a JOIN "AttendanceLearners" al ON al."attendanceId" = a.id LEFT JOIN "AttendanceCourses" ac ON ac."attendanceId" = a.id WHERE al."learnersId" = ANY($1::uuid[]) ORDER BY a."classDate" DESC NULLS LAST LIMIT 2000', params: [studentIds] }),
      ]);
      const coursesById = new Map(coursesResult.records.map(row => [row.id, row]));
      const learnersById = new Map(family.learners.map(row => [row.id, row]));
      const teachers = staffResult.records.filter(row => row.role === 'Teacher' && row.accessStatus === 'Active' && ids(row.courseAssignments).some(id => courseIds.includes(id))).flatMap(row => ids(row.courseAssignments).filter(id => courseIds.includes(id)).map(courseId => ({ email: row.email ?? '', courseId, courseName: coursesById.get(courseId)?.courseName ?? 'Course' })));
      const conversations = messagesResult.records.filter(row => row.senderEmail?.trim().toLowerCase() === family.familyEmail).map(row => {
        const learnerId = ids(row.learner)[0];
        const courseId = ids(row.course)[0];
        const courseName = coursesById.get(courseId ?? '')?.courseName ?? 'Course';
        const replies = repliesResult.records.filter(reply => ids(reply.conversation).includes(row.id)).sort((a, b) => (a.sentAt ?? '').localeCompare(b.sentAt ?? ''));
        return { ...row, learnerName: learnersById.get(learnerId ?? '')?.learnerName ?? 'Student', courseName, recipientLabel: row.recipientType === 'Teacher' ? `${firstName(row.recipientEmail)} · ${courseName} teacher` : 'TrueLearners Admin', replies };
      }).sort((a, b) => (b.lastActivityAt ?? b.sentAt ?? '').localeCompare(a.lastActivityAt ?? a.sentAt ?? ''));
      const relevantAnnouncements = announcementsResult.records.filter(row => row.audience === 'All families' || (row.audience === 'Course families' && ids(row.course).some(id => courseIds.includes(id))) || (row.audience === 'Individual' && row.recipients?.split(/\r?\n/).some(email => email.trim().toLowerCase() === family.familyEmail)));
      const attendance = attendanceResult.rows.map(row => ({ id: String(row.id), status: row.status ? String(row.status) : '', note: row.note ? String(row.note) : '', classDate: row.classDate ? String(row.classDate).slice(0, 10) : '', learnerId: String(row.learnerId), courseId: row.courseId ? String(row.courseId) : '' }));
      const students = family.learners.map(row => ({ ...row, courseNames: ids(row.course).map(id => coursesById.get(id)?.courseName ?? 'Course') }));
      const recipients = [{ type: 'Admin', email: 'admin@truelearners.org', label: 'TrueLearners Admin' }, ...teachers.map(row => ({ type: 'Teacher', email: row.email, courseId: row.courseId, label: `${firstName(row.email)} · ${row.courseName} teacher` }))];
      return { family: { guardianName: family.guardianName, familyEmail: family.familyEmail, phone: family.enrollments[0]?.phone ?? '', emergencyContactName: family.enrollments[0]?.emergencyContactName ?? '', emergencyContactPhone: family.enrollments[0]?.emergencyContactPhone ?? '' }, students, courses: courseIds.map(id => coursesById.get(id)).filter((course): course is NonNullable<typeof course> => Boolean(course)), attendance, announcements: relevantAnnouncements, conversations, recipients };
    } catch (error) {
      await reportIssue({ title: 'Parent portal could not load family records', source: 'Parent portal', details: error instanceof Error ? error.message : 'Unexpected error loading family records.' });
      throw error;
    }
  },
});
