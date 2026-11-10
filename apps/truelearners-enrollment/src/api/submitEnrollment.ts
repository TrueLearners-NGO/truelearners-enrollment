import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';

const learnerSchema = z.object({ firstName: z.string(), lastName: z.string(), grade: z.string(), courseId: z.string(), email: z.string().optional(), dateOfBirth: z.string().optional(), gender: z.string().optional() });
const inputSchema = z.object({ submissionId: z.string().min(8), guardianName: z.string(), familyEmail: z.string().email(), phone: z.string().optional(), emergencyContactName: z.string().optional(), emergencyContactPhone: z.string().optional(), agreementSigned: z.boolean().optional(), learners: z.array(learnerSchema).min(1).max(20) });
const outputSchema = z.object({ enrollmentId: z.string(), learners: z.array(z.object({ id: z.string(), name: z.string(), grade: z.string(), courseName: z.string(), enrollmentCode: z.string() })), emailSent: z.boolean() });
const SUPPORT = 'support@truelearners.org';
const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
const DEFAULT_BODY = 'Hi [Parent First Name],\n\nThank you for registering with TrueLearners! Your registration was received.\n\n[Learner List]\n\nSave each enrollment code and use it when accessing the corresponding course. If you need help enrolling, reply to this email or contact [Support Email].\n\nFrench 2 is available on demand. Please contact us at support@truelearners.org for more information.';

function gradeNumber(value: string) {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (['k', 'kindergarten', 'kinder'].includes(normalized)) return 0;
  const match = normalized.match(/^(?:grade\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*grade)?$/);
  if (!match) return null;
  const grade = Number(match[1]);
  return grade >= 1 && grade <= 12 ? grade : null;
}
function linkedIds(value: string | string[] | undefined) { return Array.isArray(value) ? value : value ? [value] : []; }
function escapeMarkdown(value: string) { return value.replace(/[\\`*_{}\[\]()#+\-.!|>]/g, '\\$&'); }

export default createEndpoint({
  description: 'Validates and records a family course registration',
  inputSchema,
  outputSchema,
  execute: async ({ input, context }) => {
    const data = inputSchema.parse(input);
    if (!data.guardianName.trim()) throw new Error('Please enter the parent or guardian name.');
    if (data.learners.some(learner => !learner.firstName.trim() || !learner.lastName.trim())) throw new Error('Enter each learner’s first and last name before submitting.');
    const existing = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (existing) {
      const ids = linkedIds(existing.learners);
      const old = ids.length ? await zite.learners.findAll({ filters: { id: { in: ids } }, limit: 100 }) : { records: [] };
      const courses = await zite.courses.findAll({ limit: 100 });
      const courseNames = new Map(courses.records.map(course => [course.id, course.courseName ?? '']));
      return { enrollmentId: existing.id, learners: old.records.map(l => ({ id: l.id, name: l.learnerName ?? '', grade: l.grade ?? '', courseName: linkedIds(l.course).map(id => courseNames.get(id) ?? '').filter(Boolean)[0] ?? '', enrollmentCode: l.enrollmentCode ?? '' })), emailSent: Boolean(existing.confirmationEmailSent) };
    }
    const courseResult = await zite.courses.findAll({ limit: 100 });
    const byId = new Map(courseResult.records.map(c => [c.id, c]));
    const checked = data.learners.map(learner => {
      const grade = gradeNumber(learner.grade);
      const course = byId.get(learner.courseId);
      const courseName = course?.courseName?.trim().toLowerCase();
      const minimumGrade = courseName === 'intro to french' ? 3 : courseName === 'french 1' ? 6 : Number(course?.minimumGrade ?? 99);
      const key = courseName === 'intro to french' ? 'itfTL' : courseName === 'french 1' ? 'FR1TL' : course?.enrollmentKey;
      const availabilityOkay = courseName === 'intro to french' || courseName === 'french 1' || course?.availability === 'Open';
      if (grade === null || !course || courseName === 'french 2' || !availabilityOkay || grade < minimumGrade || !key) {
        throw new Error(`That course is not available for ${learner.firstName || 'this learner'} at the selected grade. Please check the grade and course.`);
      }
      return { learner, course, enrollmentKey: key };
    });
    const accountId = context.user?.email?.trim().toLowerCase() === data.familyEmail.trim().toLowerCase() ? context.user.id : undefined;
    const enrollment = await zite.enrollments.create({ record: { guardianName: data.guardianName.trim(), familyEmail: data.familyEmail.toLowerCase(), phone: data.phone || null, emergencyContactName: data.emergencyContactName || null, emergencyContactPhone: data.emergencyContactPhone || null, agreementSigned: Boolean(data.agreementSigned), submissionId: data.submissionId, status: 'New', source: 'Form', confirmationEmailSent: false, familyAccount: accountId || null, staffNotes: null } });
    const learners = await zite.learners.bulkCreate({ records: checked.map(({ learner, course, enrollmentKey }) => ({ learnerName: `${learner.firstName.trim()} ${learner.lastName.trim()}`, firstName: learner.firstName.trim(), lastName: learner.lastName.trim(), learnerEmail: learner.email || null, dateOfBirth: learner.dateOfBirth || null, gender: learner.gender || null, age: null, grade: learner.grade, course: course.id, eligibilityResult: 'Eligible', enrollmentCode: enrollmentKey, inLms: false, enrollment: enrollment.id })) });
    await zite.auditLogs.bulkCreate({ records: learners.records.map((record, index) => ({ action: 'Student account created', category: 'Student', entityType: 'Learner', entityId: record.id, details: `${record.learnerName ?? ''} · ${checked[index].course.courseName ?? ''} · submitted by ${data.guardianName.trim()} (${data.familyEmail})`, actor: accountId || null })) });
    const resultLearners = learners.records.map((record, index) => ({ id: record.id, name: record.learnerName ?? '', grade: record.grade ?? '', courseName: checked[index].course.courseName ?? '', enrollmentCode: checked[index].enrollmentKey }));
    const appSummary = resultLearners.map(learner => `${learner.name} · ${learner.grade} · ${learner.courseName}`).join('\n');
    try { await Email.send({ to: 'admin@truelearners.org', subject: 'New TrueLearners application received', body: [{ type: 'text', content: `A new family application was received for ${data.guardianName.trim()}.\n\n${appSummary}` }], layout: 'plain' }); }
    catch (error) { console.error('Admin application notification failed', error); }
    try {
      const staffUsers = await zite.auth.findAllUsers({ appIds: ['jzg8fs2mcw'], limit: 500 });
      for (const course of new Set(checked.map(entry => entry.course))) {
        const teacherEmails = staffUsers.records.filter(user => linkedIds(course.teachers).includes(user.id)).map(user => user.email);
        const assigned = resultLearners.filter(learner => learner.courseName === course.courseName).map(learner => `${learner.name} · ${learner.grade}`).join('\n');
        if (teacherEmails.length && assigned) await Email.send({ to: teacherEmails, subject: `New students assigned to ${course.courseName}`, body: [{ type: 'text', content: `New learners have been assigned to your course:\n\n${assigned}` }], layout: 'plain' });
      }
    } catch (error) { console.error('Teacher application notification failed', error); }
    const list = resultLearners.map(l => `**${escapeMarkdown(l.name)}** — ${escapeMarkdown(l.grade)} · ${escapeMarkdown(l.courseName)}\nEnrollment code: **${l.enrollmentCode}**\nSave this code and use it when enrolling in ${escapeMarkdown(l.courseName)}.`).join('\n\n');
    let emailSent = false;
    try {
      const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
      const parentFirst = data.guardianName.trim().split(/\s+/)[0];
      const subject = (template?.subject || `Registration received, ${parentFirst}!`).replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName);
      const body = (template?.body || DEFAULT_BODY).replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName).replaceAll('[Support Email]', SUPPORT).replaceAll('[Learner List]', list);
      await Email.send({ to: data.familyEmail.toLowerCase(), cc: [SUPPORT], subject, logo: { url: LOGO, width: 140, height: 100 }, body: [{ type: 'text', content: body }] });
      emailSent = true;
      await zite.enrollments.update({ id: enrollment.id, record: { confirmationEmailSent: true } });
    } catch (error) { console.error('Enrollment confirmation email failed', error); }
    return { enrollmentId: enrollment.id, learners: resultLearners, emailSent };
  },
});
