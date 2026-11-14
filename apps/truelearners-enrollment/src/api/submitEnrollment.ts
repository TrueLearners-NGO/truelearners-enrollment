import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';

const learnerSchema = z.object({ firstName: z.string(), lastName: z.string(), grade: z.string(), courseId: z.string(), email: z.string().email() });
const inputSchema = z.object({ submissionId: z.string().min(8), guardianName: z.string(), familyEmail: z.string().email(), phone: z.string().optional(), emergencyContactName: z.string().optional(), emergencyContactPhone: z.string().optional(), agreementSigned: z.boolean().optional(), learners: z.array(learnerSchema).min(1).max(20) });
const outputSchema = z.object({ enrollmentId: z.string(), learners: z.array(z.object({ id: z.string(), name: z.string(), grade: z.string(), courseName: z.string(), enrollmentCode: z.string(), moodleEnrolled: z.boolean() })), emailSent: z.boolean() });
const SUPPORT = 'support@truelearners.org';
const MOODLE_URL = 'https://truelearners.org';
const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
const DEFAULT_BODY = 'Hi [Parent First Name],\n\nThank you for registering with TrueLearners! Your registration is confirmed.\n\n[Learner List]\n\nNew Moodle accounts must set a new password immediately after the first login. If Moodle setup is unavailable, use that learner’s course enrollment key as the fallback.\n\nFrench 2 is available on demand. Please contact us at support@truelearners.org for more information.\n\nQuestions? Email [Support Email].';

type MoodleUser = { id: number; username?: string; email?: string };
function linkedIds(value: string | string[] | undefined) { return Array.isArray(value) ? value : value ? [value] : []; }
function escapeMarkdown(value: string) { return value.replace(/[\\`*_{}\[\]()#+\-.!|>]/g, '\\$&'); }
function randomPassword() {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@%&'];
  const all = groups.join('');
  const bytes = crypto.getRandomValues(new Uint8Array(40));
  const password = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let index = 4; index < 20; index++) password.push(all[bytes[index] % all.length]);
  for (let index = password.length - 1; index > 0; index--) {
    const other = bytes[20 + index] % (index + 1);
    [password[index], password[other]] = [password[other], password[index]];
  }
  return password.join('');
}
async function moodleCall(token: string, functionName: string, fields: Record<string, string>) {
  const body = new URLSearchParams({ wstoken: token, wsfunction: functionName, moodlewsrestformat: 'json', ...fields });
  const response = await fetch(`${MOODLE_URL}/webservice/rest/server.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status}`);
  const result = await response.json() as MoodleUser[] | MoodleUser | { exception?: string; message?: string; errorcode?: string };
  if (!Array.isArray(result) && result && typeof result === 'object' && 'exception' in result) throw new Error(result.message || result.errorcode || 'Moodle rejected the request');
  return result;
}
async function provisionMoodle(learner: z.infer<typeof learnerSchema>, courseId: number, token: string) {
  const found = await moodleCall(token, 'core_user_get_users_by_field', { field: 'email', 'values[0]': learner.email.toLowerCase() }) as MoodleUser[];
  let user = Array.isArray(found) ? found.find(item => item.email?.toLowerCase() === learner.email.toLowerCase()) : undefined;
  let password: string | undefined;
  if (!user) {
    password = randomPassword();
    const created = await moodleCall(token, 'core_user_create_users', {
      'users[0][username]': learner.email.toLowerCase(), 'users[0][password]': password,
      'users[0][firstname]': learner.firstName.trim(), 'users[0][lastname]': learner.lastName.trim(),
      'users[0][email]': learner.email.toLowerCase(), 'users[0][auth]': 'manual',
      'users[0][preferences][0][type]': 'auth_forcepasswordchange', 'users[0][preferences][0][value]': '1',
    }) as MoodleUser[];
    user = Array.isArray(created) ? created[0] : undefined;
    if (!user?.id) throw new Error('Moodle did not return the new student account.');
  }
  let enrolled = false;
  try {
    await moodleCall(token, 'enrol_manual_enrol_users', { 'enrolments[0][roleid]': '5', 'enrolments[0][userid]': String(user.id), 'enrolments[0][courseid]': String(courseId) });
    enrolled = true;
  } catch (error) { console.error('Moodle account exists but course enrollment failed', error); }
  return { username: user.username || learner.email.toLowerCase(), password, created: Boolean(password), enrolled, userId: user.id };
}

export default createEndpoint({
  description: 'Validates a family registration and provisions Moodle student access',
  inputSchema,
  outputSchema,
  execute: async ({ input, context }) => {
    const data = inputSchema.parse(input);
    if (!data.guardianName.trim()) throw new Error('Please enter the parent or guardian name.');
    if (data.learners.some(learner => !learner.firstName.trim() || !learner.lastName.trim())) throw new Error('Enter each learner’s first and last name before submitting.');
    const duplicateEmails = data.learners.map(learner => learner.email.trim().toLowerCase());
    if (new Set(duplicateEmails).size !== duplicateEmails.length) throw new Error('Each learner needs a unique email address for their Moodle username.');
    const existing = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (existing) {
      const ids = linkedIds(existing.learners);
      const old = ids.length ? await zite.learners.findAll({ filters: { id: { in: ids } }, limit: 100 }) : { records: [] };
      const courses = await zite.courses.findAll({ limit: 100 });
      const courseNames = new Map(courses.records.map(course => [course.id, course.courseName ?? '']));
      return { enrollmentId: existing.id, learners: old.records.map(l => ({ id: l.id, name: l.learnerName ?? '', grade: l.grade ?? '', courseName: linkedIds(l.course).map(id => courseNames.get(id) ?? '').filter(Boolean)[0] ?? '', enrollmentCode: l.enrollmentCode ?? '', moodleEnrolled: Boolean(l.inLms) })), emailSent: Boolean(existing.confirmationEmailSent) };
    }
    const courseResult = await zite.courses.findAll({ limit: 100 });
    const byId = new Map(courseResult.records.map(c => [c.id, c]));
    const checked = data.learners.map(learner => {
      const grade = Number(learner.grade === 'Kindergarten' ? 0 : learner.grade.replace('Grade ', ''));
      const course = byId.get(learner.courseId);
      const courseName = course?.courseName?.trim().toLowerCase();
      const minimumGrade = courseName === 'intro to french' ? 3 : courseName === 'french 1' ? 6 : Number(course?.minimumGrade ?? 99);
      const key = courseName === 'intro to french' ? 'itfTL' : courseName === 'french 1' ? 'FR1TL' : course?.enrollmentKey;
      const availabilityOkay = courseName === 'intro to french' || courseName === 'french 1' || course?.availability === 'Open';
      if (!Number.isInteger(grade) || !course || courseName === 'french 2' || !availabilityOkay || grade < minimumGrade || !key) {
        throw new Error(`That course is not available for ${learner.firstName || 'this learner'} at the selected grade. Please check the grade and course.`);
      }
      return { learner, course, enrollmentKey: key };
    });
    const accountId = context.user?.email?.trim().toLowerCase() === data.familyEmail.trim().toLowerCase() ? context.user.id : undefined;
    const enrollment = await zite.enrollments.create({ record: { guardianName: data.guardianName.trim(), familyEmail: data.familyEmail.toLowerCase(), phone: data.phone || null, emergencyContactName: data.emergencyContactName || null, emergencyContactPhone: data.emergencyContactPhone || null, agreementSigned: Boolean(data.agreementSigned), submissionId: data.submissionId, status: 'New', source: 'Form', confirmationEmailSent: false, familyAccount: accountId || null, staffNotes: null } });
    const learners = await zite.learners.bulkCreate({ records: checked.map(({ learner, course, enrollmentKey }) => ({ learnerName: `${learner.firstName.trim()} ${learner.lastName.trim()}`, firstName: learner.firstName.trim(), lastName: learner.lastName.trim(), learnerEmail: learner.email.trim().toLowerCase(), dateOfBirth: null, gender: null, age: null, grade: learner.grade, course: course.id, eligibilityResult: 'Eligible', enrollmentCode: enrollmentKey, inLms: false, enrollment: enrollment.id })) });
    const moodleResults: Array<{ username: string; password?: string; enrolled: boolean; created: boolean; userId?: number }> = [];
    const token = process.env.ZITE_MOODLE_REST_TOKEN;
    for (const entry of checked) {
      const courseId = Number(entry.course.moodleCourseId);
      if (!token || !Number.isInteger(courseId) || courseId <= 0) {
        moodleResults.push({ username: entry.learner.email.toLowerCase(), enrolled: false, created: false });
        continue;
      }
      try {
        const result = await provisionMoodle(entry.learner, courseId, token);
        moodleResults.push(result);
      } catch (error) {
        console.error(`Moodle provisioning failed for course ${entry.course.courseName}`, error);
        moodleResults.push({ username: entry.learner.email.toLowerCase(), enrolled: false, created: false });
      }
    }
    await Promise.all(learners.records.map((record, index) => {
      const moodle = moodleResults[index];
      const courseId = Number(checked[index].course.moodleCourseId);
      return zite.learners.update({ id: record.id, record: {
        inLms: moodle?.enrolled ?? false,
        ...(moodle?.userId ? { moodleUserId: moodle.userId, moodleRosterKey: `${moodle.userId}:${courseId}` } : {}),
      } });
    }));
    await zite.auditLogs.bulkCreate({ records: learners.records.map((record, index) => ({ action: 'Student registration received', category: 'Student', entityType: 'Learner', entityId: record.id, details: `${record.learnerName ?? ''} · ${checked[index].course.courseName ?? ''} · Moodle ${moodleResults[index]?.enrolled ? 'enrolled' : 'fallback key required'}`, actor: accountId || null, actorEmail: data.familyEmail.trim().toLowerCase() })) });
    const resultLearners = learners.records.map((record, index) => ({ id: record.id, name: record.learnerName ?? '', grade: record.grade ?? '', courseName: checked[index].course.courseName ?? '', enrollmentCode: checked[index].enrollmentKey, moodleEnrolled: moodleResults[index]?.enrolled ?? false }));
    const appSummary = resultLearners.map(learner => `${learner.name} · ${learner.grade} · ${learner.courseName}`).join('\n');
    try { await Email.send({ to: 'admin@truelearners.org', subject: 'New TrueLearners application received', body: [{ type: 'text', content: `A new family application was received for ${data.guardianName.trim()}.\n\n${appSummary}` }], layout: 'plain' }); }
    catch (error) { console.error('Admin application notification failed', error); }
    try {
      const staffUsers = await zite.staffAccess.findAll({ limit: 2000 });
      for (const course of new Set(checked.map(entry => entry.course))) {
        const teacherEmails = staffUsers.records.filter(user => user.role === 'Teacher' && user.accessStatus === 'Active' && linkedIds(user.courseAssignments).includes(course.id)).map(user => user.email).filter((email): email is string => Boolean(email));
        const assigned = resultLearners.filter(learner => learner.courseName === course.courseName).map(learner => `${learner.name} · ${learner.grade}`).join('\n');
        if (teacherEmails.length && assigned) await Email.send({ to: teacherEmails, subject: `New students assigned to ${course.courseName}`, body: [{ type: 'text', content: `New learners have been assigned to your course:\n\n${assigned}` }], layout: 'plain' });
      }
    } catch (error) { console.error('Teacher application notification failed', error); }
    const list = resultLearners.map((learner, index) => {
      const moodle = moodleResults[index];
      const account = moodle?.created
        ? `Moodle account created.\nUsername: **${escapeMarkdown(moodle.username)}**\nTemporary password: **${moodle.password}**\nYou will be asked to reset this password the first time you log in.`
        : moodle?.enrolled
          ? `Moodle account already existed and is enrolled in ${escapeMarkdown(learner.courseName)}.\nUsername: **${escapeMarkdown(moodle.username)}**\nUse the password already associated with this Moodle account.`
          : '';
      const access = moodle?.enrolled ? account : `${account ? `${account}\n` : ''}Moodle course enrollment could not be completed. Use the course enrollment key below as the fallback and contact ${SUPPORT} if you need help.`;
      return `**${escapeMarkdown(learner.name)}** — ${escapeMarkdown(learner.grade)} · ${escapeMarkdown(learner.courseName)}\n${access}\n${moodle?.enrolled ? '' : `Enrollment key: **${learner.enrollmentCode}**`}`;
    }).join('\n\n');
    let emailSent = false;
    try {
      const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
      const parentFirst = data.guardianName.trim().split(/\s+/)[0];
      const subject = (template?.subject || `Your TrueLearners Moodle access, ${parentFirst}!`).replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName);
      const templateBody = template?.body || DEFAULT_BODY;
      const body = templateBody.replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName).replaceAll('[Support Email]', SUPPORT).replaceAll('[Learner List]', list).replaceAll('Save each enrollment code and use it when enrolling in the corresponding course.', 'Use the Moodle login details below. Enrollment keys are only a fallback when Moodle setup is unavailable.');
      const withLearnerDetails = templateBody.includes('[Learner List]') ? body : `${body}\n\n${list}`;
      const hasMoodleAccess = moodleResults.some(result => result.enrolled || result.created);
      const loginInstructions = hasMoodleAccess
        ? 'Click **Log in** and enter each Moodle username above. Use the temporary password shown for new accounts; existing accounts use their current password. New accounts must set a new password immediately after the first login. Learners can then open their assigned courses and assignments.'
        : 'Moodle setup was unavailable for these courses. Use the fallback course key shown above, or contact support if a Moodle account is still needed.';
      const instructions = `\n\n${loginInstructions}`;
      await Email.send({ to: data.familyEmail.toLowerCase(), cc: [SUPPORT], subject, logo: { url: LOGO, width: 140, height: 100 }, body: [{ type: 'text', content: withLearnerDetails }, { type: 'button', label: 'Go to the main website', href: 'https://truelearners.org', alignment: 'center' }, { type: 'text', content: instructions }] });
      emailSent = true;
      await zite.enrollments.update({ id: enrollment.id, record: { confirmationEmailSent: true } });
    } catch (error) { console.error('Enrollment confirmation email failed', error); }
    return { enrollmentId: enrollment.id, learners: resultLearners, emailSent };
  },
});
