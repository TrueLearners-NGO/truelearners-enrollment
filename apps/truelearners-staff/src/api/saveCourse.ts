import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { requireStaff, ids, STAFF_APP_ID } from '../lib/staffAccess';

const schema = z.object({ id: z.string().optional(), courseName: z.string().min(1), minimumGrade: z.number().int().min(0).max(12), enrollmentKey: z.string().optional(), moodleCourseId: z.number().int().positive().nullable().optional(), availability: z.enum(['Open', 'On demand', 'Hidden']), unavailableMessage: z.string().optional(), description: z.string().optional(), sortOrder: z.number().int().optional(), teachers: z.array(z.string()).optional() });
const protectedNames = new Set(['intro to french', 'french 1', 'french 2']);
const french2Message = 'French 2 is available on demand. Please contact us at support@truelearners.org for more information.';
export default createEndpoint({
  description: 'Adds or updates a staff-managed course',
  inputSchema: schema,
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => {
    const staff = requireStaff(context);
    const data = schema.parse(input);
    const courseName = data.courseName.trim();
    const courses = await zite.courses.findAll({ limit: 500 });
    const existing = data.id ? courses.records.find(row => row.id === data.id) : undefined;
    if (data.id && !existing) throw new Error('Course not found. Refresh the list and try again.');
    const oldName = existing?.courseName?.trim().toLowerCase() ?? '';
    const requestedName = courseName.toLowerCase();
    if (existing && protectedNames.has(oldName) && oldName !== requestedName) throw new Error('The original French course names are fixed so the family form can enforce their eligibility and keys.');
    if (!existing && protectedNames.has(requestedName)) throw new Error('That course already has a protected TrueLearners course entry. Edit the existing course instead.');
    if (courses.records.some(row => row.id !== data.id && row.courseName?.trim().toLowerCase() === requestedName)) throw new Error('A course with that name already exists.');
    const specialName = protectedNames.has(oldName) ? oldName : requestedName;
    if (!staff.isAdmin && data.moodleCourseId !== undefined && data.moodleCourseId !== (existing?.moodleCourseId ?? null)) throw new Error('Only admin@truelearners.org can change Moodle course IDs.');
    let minimumGrade = data.minimumGrade;
    let enrollmentKey = data.enrollmentKey?.trim() ?? '';
    let availability = data.availability;
    let unavailableMessage = data.unavailableMessage || null;
    if (specialName === 'intro to french') {
      if (minimumGrade !== 3 || enrollmentKey !== 'itfTL' || availability !== 'Open') throw new Error('Intro to French must stay Open from Grade 3 with the exact key itfTL.');
    } else if (specialName === 'french 1') {
      if (minimumGrade !== 6 || enrollmentKey !== 'FR1TL' || availability !== 'Open') throw new Error('French 1 must stay Open from Grade 6 with the exact key FR1TL.');
    } else if (specialName === 'french 2') {
      if (availability !== 'On demand') throw new Error('French 2 must stay visible as On demand and cannot be selected on the family form.');
      minimumGrade = 7; enrollmentKey = ''; unavailableMessage = french2Message;
    }
    if (availability === 'Open' && !enrollmentKey) throw new Error('An enrollment key is required for an open course.');
    const oldTeachers = ids(existing?.teachers).sort().join(',');
    const requestedTeachers = (data.teachers ?? ids(existing?.teachers)).slice().sort().join(',');
    if (oldTeachers !== requestedTeachers && !staff.isAdmin) throw new Error('Only admin@truelearners.org can assign teachers.');
    const record = { courseName, minimumGrade, enrollmentKey: enrollmentKey || null, moodleCourseId: data.moodleCourseId !== undefined ? data.moodleCourseId : existing?.moodleCourseId ?? null, availability, unavailableMessage, description: data.description || null, sortOrder: data.sortOrder ?? existing?.sortOrder ?? 99, teachers: data.teachers ?? ids(existing?.teachers) };
    if (existing) {
      await zite.courses.update({ id: existing.id, record });
      await zite.auditLogs.create({ record: { action: 'Updated course settings', category: 'Course', entityType: 'Course', entityId: existing.id, details: courseName, actor: staff.id } });
      const newTeacherIds = (data.teachers ?? ids(existing.teachers)).filter(id => !ids(existing.teachers).includes(id));
      if (newTeacherIds.length) {
        const [users, learners] = await Promise.all([
          zite.auth.findAllUsers({ appIds: [STAFF_APP_ID], limit: 500 }),
          zite.learners.findAll({ limit: 2000 }),
        ]);
        const teacherEmails = users.records.filter(user => newTeacherIds.includes(user.id)).map(user => user.email).filter(Boolean);
        const studentNames = learners.records.filter(learner => ids(learner.course).includes(existing.id)).map(learner => learner.learnerName).filter(Boolean);
        if (teacherEmails.length) { try { await Email.send({ to: teacherEmails, subject: `Students assigned to ${courseName}`, body: [{ type: 'text', content: `You have been assigned to ${courseName}.\n\nCurrent students (${studentNames.length}):\n${studentNames.join('\n') || 'No students are currently enrolled.'}` }], layout: 'plain' }); } catch (error) { console.error('Teacher assignment notification failed', error); } }
      }
      return { id: existing.id };
    }
    const created = await zite.courses.create({ record });
    await zite.auditLogs.create({ record: { action: 'Created course', category: 'Course', entityType: 'Course', entityId: created.id, details: courseName, actor: staff.id } });
    return { id: created.id };
  },
});
