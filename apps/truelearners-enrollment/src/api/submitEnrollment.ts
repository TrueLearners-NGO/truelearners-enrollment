import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { ZitePdf } from 'zitejs/pdf';
import { agreementIntro, agreementSections } from '../lib/agreementContent';
import { reportIssue } from '../lib/issueReporter';
import { syncAgreement } from '../lib/onedriveAgreements';

const signatureSchema = z.string().regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).max(1_000_000);
const learnerSchema = z.object({ id: z.string().min(1).max(80), firstName: z.string(), lastName: z.string(), grade: z.string(), courseId: z.string(), email: z.string().email(), studentSignature: signatureSchema });
const inputSchema = z.object({ submissionId: z.string().min(8), guardianName: z.string(), guardianRelationship: z.string().trim().min(2).max(100), guardianSignature: signatureSchema, agreementAccepted: z.boolean(), signingSessionToken: z.string().regex(/^[a-f0-9]{64}$/).optional(), familyEmail: z.string().email(), phone: z.string().optional(), emergencyContactName: z.string().optional(), emergencyContactPhone: z.string().optional(), learners: z.array(learnerSchema).min(1).max(20) });
const outputSchema = z.object({ enrollmentId: z.string(), learners: z.array(z.object({ id: z.string(), name: z.string(), grade: z.string(), courseName: z.string(), enrollmentCode: z.string(), moodleEnrolled: z.boolean(), agreementPdfUrl: z.string() })), emailSent: z.boolean() });
function escapeHtml(value: unknown) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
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
    if (!data.agreementAccepted) throw new Error('Both the learner and parent/guardian must agree before enrolling.');
    if (!data.guardianName.trim()) throw new Error('Please enter the parent or guardian name.');
    if (data.learners.some(learner => !learner.firstName.trim() || !learner.lastName.trim())) throw new Error('Enter each learner’s first and last name before submitting.');
    const duplicateEmails = data.learners.map(learner => learner.email.trim().toLowerCase());
    if (new Set(duplicateEmails).size !== duplicateEmails.length) throw new Error('Each learner needs a unique email address for their Moodle username.');
    let signatureDate = new Date().toISOString();
    if (data.signingSessionToken) {
      const session = await zite.agreementSigningSessions.findOne({ filters: { sessionToken: data.signingSessionToken } });
      if (!session || session.status !== 'Complete' || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new Error('The QR signing session is missing or expired. Please sign the agreement again.');
      const signedStudents = JSON.parse(session.studentSignatures || '[]') as Array<{ id: string; name: string; signature: string }>;
      const expected = data.learners.map(learner => ({ id: learner.id, name: `${learner.firstName.trim()} ${learner.lastName.trim()}`.trim(), signature: learner.studentSignature }));
      if (session.guardianSignature !== data.guardianSignature || signedStudents.length !== expected.length || expected.some(learner => !signedStudents.some(saved => saved.id === learner.id && saved.name === learner.name && saved.signature === learner.signature))) throw new Error('The QR signatures do not match this registration. Please sign again.');
      signatureDate = session.signedAt || signatureDate;
    }
    const ensureAgreementPdf = async (record: { id: string; studentFiles?: Array<{ url: string; filename: string; originalName: string }> } | undefined, learner: z.infer<typeof learnerSchema>, courseName: string) => {
      const files = record?.studentFiles ?? [];
      const agreementFile = files.find(file => /signed-agreement/i.test(file.filename || file.originalName || ''));
      if (agreementFile) return { url: agreementFile.url, filename: agreementFile.filename };
      const policyHtml = agreementSections.map(section => '<section><h2>' + escapeHtml(section.title) + '</h2>' + section.paragraphs.map(paragraph => '<p>' + escapeHtml(paragraph) + '</p>').join('') + '</section>').join('');
      const learnerName = `${learner.firstName.trim()} ${learner.lastName.trim()}`.trim();
      const filename = `${learnerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-signed-agreement.pdf`;
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        @page { size: letter; margin: .7in; }
        body { font-family: Arial, Helvetica, sans-serif; color: #202b35; font-size: 10.5pt; line-height: 1.5; }
        h1 { text-align: center; color: #147d78; font-size: 23pt; margin: 0 0 5px; }
        h2 { color: #147d78; font-size: 13pt; margin: 18px 0 5px; page-break-after: avoid; }
        p { margin: 0 0 8px; }
        .brand { text-align: center; font-weight: bold; letter-spacing: .22em; color: #eb6b1b; font-size: 10pt; }
        .intro { margin: 16px 0 20px; padding: 12px; border: 1px solid #d9e5e4; background: #f2f8f7; }
        .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 18px 0; }
        .meta div { border: 1px solid #d7dfdf; padding: 9px; border-radius: 4px; }
        .label { display: block; color: #67767d; font-size: 8pt; text-transform: uppercase; letter-spacing: .08em; }
        .signatures { margin-top: 24px; page-break-inside: avoid; }
        .sig { display: inline-block; width: 47%; vertical-align: top; margin: 0 1% 12px 0; }
        .sig img { display: block; width: 100%; height: 70px; object-fit: contain; object-position: left bottom; border-bottom: 1px solid #38464d; }
        .small { color: #66777f; font-size: 8.5pt; }
        .footer { margin-top: 22px; border-top: 1px solid #d7dfdf; padding-top: 8px; color: #66777f; font-size: 8pt; }
        section { page-break-inside: avoid; }
      </style></head><body><div class="brand">TRUELEARNERS</div><h1>Student Guidelines<br>&amp; Parent/Guardian Agreement</h1><div class="intro">${escapeHtml(agreementIntro)}</div><div class="meta"><div><span class="label">Student</span>${escapeHtml(learnerName)}</div><div><span class="label">Grade and course</span>${escapeHtml(learner.grade)} · ${escapeHtml(courseName)}</div><div><span class="label">Parent/guardian</span>${escapeHtml(data.guardianName)}</div><div><span class="label">Relationship</span>${escapeHtml(data.guardianRelationship)}</div></div>${policyHtml}<div class="signatures"><h2>Signed Acknowledgment</h2><p>${escapeHtml(agreementSections[15].paragraphs.join(' '))}</p><div class="sig"><img src="${learner.studentSignature}" alt="Student signature"><strong>${escapeHtml(learnerName)}</strong><span class="label">Student signature</span></div><div class="sig"><img src="${data.guardianSignature}" alt="Parent or guardian signature"><strong>${escapeHtml(data.guardianName)}</strong><span class="label">Parent/guardian signature · ${escapeHtml(data.guardianRelationship)}</span></div><p class="small">Signed electronically on ${escapeHtml(new Date(signatureDate).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Los_Angeles' }))}. The student and parent/guardian confirmed that they read and agreed to the complete guidelines.</p></div><div class="footer">TrueLearners · An initiative to drive a better future for all students to grow and develop · truelearners.org</div></body></html>`;
      const pdf = await ZitePdf.renderHtml({ html, filename });
      const attachment = { url: pdf.url, filename: pdf.filename || filename };
      if (record) await zite.learners.update({ id: record.id, record: { studentFiles: [attachment, ...files] } });
      return attachment;
    };
    const existing = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (existing) {
      const learnerIds = linkedIds(existing.learners);
      const oldResult = learnerIds.length ? await zite.learners.findAll({ filters: { id: { in: learnerIds } }, limit: 100 }) : undefined;
      const oldRecords = oldResult?.records ?? [];
      const courses = await zite.courses.findAll({ limit: 100 });
      const courseNames = new Map(courses.records.map(course => [course.id, course.courseName ?? '']));
      const existingLearners = await Promise.all(data.learners.map(async submitted => {
        const record = oldRecords.find(row => row.learnerEmail?.toLowerCase() === submitted.email.toLowerCase());
        if (!record) throw new Error('This registration was already started, but one learner record is missing. Please contact support.');
        const courseName = linkedIds(record.course).map(id => courseNames.get(id) ?? '').filter(Boolean)[0] ?? '';
        const agreementPdf = await ensureAgreementPdf(record, submitted, courseName);
        return { id: record.id, name: record.learnerName ?? '', grade: record.grade ?? '', courseName, enrollmentCode: record.enrollmentCode ?? '', moodleEnrolled: Boolean(record.inLms), agreementPdfUrl: agreementPdf.url };
      }));
      return { enrollmentId: existing.id, learners: existingLearners, emailSent: Boolean(existing.confirmationEmailSent) };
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
    const agreementPdfs = await Promise.all(checked.map(entry => ensureAgreementPdf(undefined, entry.learner, entry.course.courseName ?? '')));
    const accountId = context.user?.email?.trim().toLowerCase() === data.familyEmail.trim().toLowerCase() ? context.user.id : undefined;
    const enrollment = await zite.enrollments.create({ record: { guardianName: data.guardianName.trim(), familyEmail: data.familyEmail.toLowerCase(), phone: data.phone || null, emergencyContactName: data.emergencyContactName || null, emergencyContactPhone: data.emergencyContactPhone || null, agreementSigned: true, submissionId: data.submissionId, status: 'New', source: 'Form', confirmationEmailSent: false, familyAccount: accountId || null, staffNotes: null } });
    const learners = await zite.learners.bulkCreate({ records: checked.map(({ learner, course, enrollmentKey }, index) => ({ learnerName: `${learner.firstName.trim()} ${learner.lastName.trim()}`, firstName: learner.firstName.trim(), lastName: learner.lastName.trim(), learnerEmail: learner.email.trim().toLowerCase(), dateOfBirth: null, gender: null, age: null, grade: learner.grade, course: course.id, eligibilityResult: 'Eligible', enrollmentCode: enrollmentKey, inLms: false, enrollment: enrollment.id, studentFiles: [agreementPdfs[index]] })) });
    const agreementPdfUrls = agreementPdfs.map(file => file.url);
    for (let index = 0; index < learners.records.length; index++) {
      const learner = learners.records[index];
      try {
        const copied = await syncAgreement(learner, checked[index].course.courseName ?? 'Course');
        await zite.learners.update({ id: learner.id, record: { agreementOneDriveLink: copied.url, agreementSyncedAt: new Date().toISOString() } });
      } catch (error) {
        await reportIssue('Signed agreement could not be copied to OneDrive', 'OneDrive sync', `${learner.learnerName ?? learner.id}: ${error instanceof Error ? error.message : 'OneDrive copy failed.'}`, learner.id);
      }
    }
    const moodleResults: Array<{ username: string; password?: string; enrolled: boolean; created: boolean; userId?: number }> = [];
    const token = process.env.ZITE_MOODLE_REST_TOKEN;
    for (const entry of checked) {
      const courseId = Number(entry.course.moodleCourseId);
      if (!token || !Number.isInteger(courseId) || courseId <= 0) {
        await reportIssue('Moodle enrollment fell back to a course key', 'Moodle fallback', `${entry.learner.firstName} ${entry.learner.lastName} · ${entry.course.courseName ?? 'Course'} · ${!token ? 'Moodle service is not configured.' : 'No numeric Moodle course ID is configured.'}`, learners.records[checked.indexOf(entry)]?.id);
        moodleResults.push({ username: entry.learner.email.toLowerCase(), enrolled: false, created: false });
        continue;
      }
      try {
        const result = await provisionMoodle(entry.learner, courseId, token);
        moodleResults.push(result);
      } catch (error) {
        console.error(`Moodle provisioning failed for course ${entry.course.courseName}`, error);
        await reportIssue('Moodle account or course setup failed', 'Moodle error', `${entry.learner.firstName} ${entry.learner.lastName} · ${entry.course.courseName ?? 'Course'} · ${error instanceof Error ? error.message : 'Moodle provisioning failed.'}`, learners.records[checked.indexOf(entry)]?.id);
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
    const resultLearners = learners.records.map((record, index) => ({ id: record.id, name: record.learnerName ?? '', grade: record.grade ?? '', courseName: checked[index].course.courseName ?? '', enrollmentCode: checked[index].enrollmentKey, moodleEnrolled: moodleResults[index]?.enrolled ?? false, agreementPdfUrl: agreementPdfUrls[index] }));
    const appSummary = resultLearners.map(learner => `${learner.name} · ${learner.grade} · ${learner.courseName}`).join('\n');
    try { await Email.send({ to: 'admin@truelearners.org', subject: 'New TrueLearners application received', body: [{ type: 'text', content: `A new family application was received for ${data.guardianName.trim()}.\n\n${appSummary}` }], layout: 'plain' }); }
    catch (error) { console.error('Admin application notification failed', error); await reportIssue('Admin enrollment notification email failed', 'Email failure', error instanceof Error ? error.message : 'Admin notification email failed.'); }
    try {
      const staffUsers = await zite.staffAccess.findAll({ limit: 2000 });
      for (const course of new Set(checked.map(entry => entry.course))) {
        const teacherEmails = staffUsers.records.filter(user => user.role === 'Teacher' && user.accessStatus === 'Active' && linkedIds(user.courseAssignments).includes(course.id)).map(user => user.email).filter((email): email is string => Boolean(email));
        const assigned = resultLearners.filter(learner => learner.courseName === course.courseName).map(learner => `${learner.name} · ${learner.grade}`).join('\n');
        if (teacherEmails.length && assigned) await Email.send({ to: teacherEmails, subject: `New students assigned to ${course.courseName}`, body: [{ type: 'text', content: `New learners have been assigned to your course:\n\n${assigned}` }], layout: 'plain' });
      }
    } catch (error) { console.error('Teacher application notification failed', error); await reportIssue('Teacher enrollment notification email failed', 'Email failure', error instanceof Error ? error.message : 'Teacher notification email failed.'); }
    const list = resultLearners.map((learner, index) => {
      const moodle = moodleResults[index];
      const account = moodle?.created
        ? `Moodle account created.\nUsername: **${escapeMarkdown(moodle.username)}**\nTemporary password: **${moodle.password}**\nYou will be asked to reset this password the first time you log in.`
        : moodle?.enrolled
          ? `Moodle account already existed and is enrolled in ${escapeMarkdown(learner.courseName)}.\nUsername: **${escapeMarkdown(moodle.username)}**\nUse the password already associated with this Moodle account.`
          : '';
      const access = moodle?.enrolled ? account : `${account ? `${account}\n` : ''}Moodle course enrollment could not be completed. Use the course enrollment key below as the fallback and contact ${SUPPORT} if you need help.`;
      return `**${escapeMarkdown(learner.name)}** — ${escapeMarkdown(learner.grade)} · ${escapeMarkdown(learner.courseName)}\n${access}\n${moodle?.enrolled ? '' : `Enrollment key: **${learner.enrollmentCode}**`}\nSigned agreement PDF: ${learner.agreementPdfUrl}`;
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
    } catch (error) { console.error('Enrollment confirmation email failed', error); await reportIssue('Family enrollment confirmation email failed', 'Email failure', `${data.familyEmail.toLowerCase()} · ${error instanceof Error ? error.message : 'Family confirmation email failed.'}`); }
    return { enrollmentId: enrollment.id, learners: resultLearners, emailSent };
  },
});
