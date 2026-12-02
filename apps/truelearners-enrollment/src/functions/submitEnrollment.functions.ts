import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { ZitePdf } from 'zitejs/pdf';
import { agreementIntro, agreementSections } from '../lib/agreementContent';
import { reportIssue } from '../lib/issueReporter';
import { syncAgreement } from '../lib/onedriveAgreements';
import { requirePortalIdentity } from '../lib/portalAccess';

const signatureSchema = z.string().regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).max(1_000_000);
const learnerSchema = z.object({
  id: z.string().min(1).max(80), recordId: z.string().optional(),
  firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100),
  grade: z.string().min(1), courseId: z.string().min(1), email: z.string().trim().email(),
  studentSignature: signatureSchema.optional(), guardianSignature: signatureSchema.optional(),
  signingSessionToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
const inputSchema = z.object({
  sessionToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  submissionId: z.string().min(8), guardianName: z.string().trim().min(2).max(120),
  guardianRelationship: z.string().trim().min(2).max(100), familyEmail: z.string().email(),
  phone: z.string().max(40).optional(), agreementAccepted: z.boolean(),
  learners: z.array(learnerSchema).min(1).max(20),
});
const outputSchema = z.object({
  enrollmentId: z.string(),
  learners: z.array(z.object({ id: z.string(), name: z.string(), grade: z.string(), courseName: z.string(), enrollmentCode: z.string(), moodleEnrolled: z.boolean(), agreementPdfUrl: z.string() })),
  emailSent: z.boolean(),
});
const SUPPORT = 'support@truelearners.org';
const MOODLE_URL = 'https://truelearners.org';
const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
type MoodleUser = { id: number; username?: string; email?: string };
type MoodleAccess = { username: string; userId?: number; password?: string; created: boolean; enrolled: boolean };
const ids = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
function escapeHtml(value: unknown) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function escapeMarkdown(value: string) { return value.replace(/[\\`*_{}\[\]()#+\-.!|>]/g, '\\$&'); }
function randomPassword() {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@%&'];
  const all = groups.join(''); const bytes = crypto.getRandomValues(new Uint8Array(40));
  const password = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let index = 4; index < 20; index++) password.push(all[bytes[index] % all.length]);
  for (let index = password.length - 1; index > 0; index--) { const other = bytes[20 + index] % (index + 1); [password[index], password[other]] = [password[other], password[index]]; }
  return password.join('');
}
async function moodleCall(token: string, functionName: string, fields: Record<string, string>) {
  const response = await fetch(`${MOODLE_URL}/webservice/rest/server.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ wstoken: token, wsfunction: functionName, moodlewsrestformat: 'json', ...fields }) });
  if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status}`);
  const result = await response.json() as MoodleUser[] | MoodleUser | { exception?: string; message?: string; errorcode?: string };
  if (!Array.isArray(result) && result && typeof result === 'object' && 'exception' in result) throw new Error(result.message || result.errorcode || 'Moodle rejected the request');
  return result;
}
async function getOrCreateMoodleUser(learner: z.infer<typeof learnerSchema>, token: string): Promise<MoodleAccess> {
  const email = learner.email.toLowerCase();
  const found = await moodleCall(token, 'core_user_get_users_by_field', { field: 'email', 'values[0]': email }) as MoodleUser[];
  const existing = Array.isArray(found) ? found.find(row => row.email?.trim().toLowerCase() === email) : undefined;
  if (existing?.id) return { username: existing.username || email, userId: existing.id, created: false, enrolled: false };
  const password = randomPassword();
  const created = await moodleCall(token, 'core_user_create_users', {
    'users[0][username]': email, 'users[0][password]': password,
    'users[0][firstname]': learner.firstName, 'users[0][lastname]': learner.lastName,
    'users[0][email]': email, 'users[0][auth]': 'manual',
    'users[0][preferences][0][type]': 'auth_forcepasswordchange', 'users[0][preferences][0][value]': '1',
  }) as MoodleUser[];
  const user = Array.isArray(created) ? created[0] : undefined;
  if (!user?.id) throw new Error('Moodle did not return the new student account.');
  return { username: user.username || email, userId: user.id, password, created: true, enrolled: false };
}
async function createAgreementPdf(input: z.infer<typeof learnerSchema>, parent: { name: string; relationship: string }, courseName: string, signedAt: string) {
  const learnerName = `${input.firstName} ${input.lastName}`.trim();
  const policyHtml = agreementSections.map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join('')}</section>`).join('');
  const filename = `${learnerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-signed-agreement.pdf`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:letter;margin:.7in}body{font-family:Arial,Helvetica,sans-serif;color:#202b35;font-size:10.5pt;line-height:1.5}h1{text-align:center;color:#147d78;font-size:23pt}h2{color:#147d78;font-size:13pt;margin:18px 0 5px}p{margin:0 0 8px}.brand{text-align:center;font-weight:bold;letter-spacing:.22em;color:#eb6b1b;font-size:10pt}.intro{margin:16px 0 20px;padding:12px;border:1px solid #d9e5e4;background:#f2f8f7}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:18px 0}.meta div{border:1px solid #d7dfdf;padding:9px;border-radius:4px}.label{display:block;color:#67767d;font-size:8pt;text-transform:uppercase;letter-spacing:.08em}.signatures{margin-top:24px;page-break-inside:avoid}.sig{display:inline-block;width:47%;vertical-align:top;margin:0 1% 12px 0}.sig img{display:block;width:100%;height:70px;object-fit:contain;object-position:left bottom;border-bottom:1px solid #38464d}.small{color:#66777f;font-size:8.5pt}.footer{margin-top:22px;border-top:1px solid #d7dfdf;padding-top:8px;color:#66777f;font-size:8pt}section{page-break-inside:avoid}</style></head><body><div class="brand">TRUELEARNERS</div><h1>Student Guidelines<br>&amp; Parent/Guardian Agreement</h1><div class="intro">${escapeHtml(agreementIntro)}</div><div class="meta"><div><span class="label">Student</span>${escapeHtml(learnerName)}</div><div><span class="label">Grade and course</span>${escapeHtml(input.grade)} · ${escapeHtml(courseName)}</div><div><span class="label">Parent/guardian</span>${escapeHtml(parent.name)}</div><div><span class="label">Relationship</span>${escapeHtml(parent.relationship)}</div></div>${policyHtml}<div class="signatures"><h2>Signed Acknowledgment</h2><p>${escapeHtml(agreementSections[15].paragraphs.join(' '))}</p><div class="sig"><img src="${input.studentSignature}" alt="Student signature"><strong>${escapeHtml(learnerName)}</strong><span class="label">Student signature</span></div><div class="sig"><img src="${input.guardianSignature}" alt="Parent signature"><strong>${escapeHtml(parent.name)}</strong><span class="label">Parent/guardian signature · ${escapeHtml(parent.relationship)}</span></div><p class="small">Signed electronically on ${escapeHtml(new Date(signedAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Los_Angeles' }))}.</p></div><div class="footer">TrueLearners · An initiative to drive a better future for all students to grow and develop · truelearners.org</div></body></html>`;
  const pdf = await ZitePdf.renderHtml({ html, filename });
  return { url: pdf.url, filename: pdf.filename || filename };
}
function signedPdf(row?: { studentFiles?: Array<{ url: string; filename?: string; originalName?: string }> }): { url: string; filename: string } | undefined {
  const file = row?.studentFiles?.find(item => /signed-agreement/i.test(item.filename || item.originalName || ''));
  return file ? { url: file.url, filename: file.filename || file.originalName || 'signed-agreement.pdf' } : undefined;
}

export const submitEnrollment = publicFn({
  method: 'POST',
  description: 'Enrolls students, reuses family and Moodle accounts, and saves one signed agreement per student',
})
  .validator(inputSchema)
  .handler(async ({ data: input, context }) => {
    const data = inputSchema.parse(input);
    const user = context.user;
    const portalFamily = data.sessionToken ? await requirePortalIdentity(user, data.sessionToken) : null;
    if (!user && !portalFamily) throw new Error('Please sign in to start a family registration.');
    const familyEmail = (portalFamily?.familyEmail ?? user!.email).trim().toLowerCase();
    if (user && portalFamily && user.email.trim().toLowerCase() !== familyEmail) throw new Error('This portal session belongs to a different family account.');
    if (data.familyEmail.trim().toLowerCase() !== familyEmail) throw new Error('Use the verified email on your family portal account for this registration.');
    const familyAccountId = user?.id ?? portalFamily?.enrollments.flatMap(row => ids(row.familyAccount)).find(Boolean);
    if (!data.agreementAccepted) throw new Error('Please confirm the guidelines and rules before enrolling.');

    const alreadySubmitted = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (alreadySubmitted) {
      if (alreadySubmitted.familyEmail?.trim().toLowerCase() !== familyEmail) throw new Error('This registration does not belong to the signed-in family.');
      const linked = await zite.learners.findAll({ filters: { enrollment: alreadySubmitted.id }, limit: 100 });
      const courseResult = await zite.courses.findAll({ limit: 100 });
      const courseNames = new Map(courseResult.records.map(course => [course.id, course.courseName ?? 'Course']));
      return { enrollmentId: alreadySubmitted.id, learners: linked.records.map(row => ({ id: row.id, name: row.learnerName ?? '', grade: row.grade ?? '', courseName: ids(row.course).map(id => courseNames.get(id)).filter(Boolean).join(', ') || 'Course', enrollmentCode: row.enrollmentCode ?? '', moodleEnrolled: Boolean(row.inLms), agreementPdfUrl: signedPdf(row)?.url ?? '' })), emailSent: Boolean(alreadySubmitted.confirmationEmailSent) };
    }

    const [courseResult, allLearners, allEnrollments] = await Promise.all([
      zite.courses.findAll({ limit: 2000 }), zite.learners.findAll({ limit: 2000 }), zite.enrollments.findAll({ limit: 2000 }),
    ]);
    const courses = new Map(courseResult.records.map(course => [course.id, course]));
    const familyEnrollmentIds = new Set(allEnrollments.records.filter(row => row.familyEmail?.trim().toLowerCase() === familyEmail || Boolean(familyAccountId && ids(row.familyAccount).includes(familyAccountId))).map(row => row.id));
    const belongsToFamily = (row: typeof allLearners.records[number]) => Boolean(familyAccountId && ids(row.parentAccount).includes(familyAccountId)) || ids(row.enrollment).some(id => familyEnrollmentIds.has(id));
    const checked = data.learners.map(item => {
      const course = courses.get(item.courseId);
      const grade = item.grade.trim().toLowerCase() === 'kindergarten' ? 0 : Number(item.grade.replace(/^Grade\s*/i, ''));
      const courseName = course?.courseName?.trim().toLowerCase();
      const minimumGrade = courseName === 'intro to french' ? 3 : courseName === 'french 1' ? 6 : Number(course?.minimumGrade ?? 99);
      const enrollmentKey = courseName === 'intro to french' ? 'itfTL' : courseName === 'french 1' ? 'FR1TL' : course?.enrollmentKey ?? '';
      if (!course || courseName === 'french 2' || (course.availability !== 'Open' && !['intro to french', 'french 1'].includes(courseName ?? '')) || !Number.isFinite(grade) || grade < minimumGrade || !enrollmentKey) throw new Error(`That course is not available for ${item.firstName}. Choose an open course that matches the student’s grade.`);
      let existing = item.recordId ? allLearners.records.find(row => row.id === item.recordId) : undefined;
      if (item.recordId && (!existing || !belongsToFamily(existing))) throw new Error('That saved student is not linked to your family. Please contact support.');
      if (!existing) {
        const sameIdentity = allLearners.records.filter(row => row.learnerEmail?.trim().toLowerCase() === item.email.trim().toLowerCase() && (row.firstName?.trim().toLowerCase() === item.firstName.toLowerCase() && row.lastName?.trim().toLowerCase() === item.lastName.toLowerCase()));
        existing = sameIdentity.find(belongsToFamily);
        if (!existing && sameIdentity.some(row => !belongsToFamily(row))) throw new Error('A student with these details is already connected to another family. Please contact support so staff can link the account safely.');
      }
      return { input: item, course, courseName: course.courseName ?? 'Course', enrollmentKey, existing };
    });
    for (const entry of checked) {
      const savedAgreement = signedPdf(entry.existing);
      if (!savedAgreement && !entry.existing?.agreementSignedAt && (!entry.input.studentSignature || !entry.input.guardianSignature)) throw new Error(`Please complete ${entry.input.firstName}’s agreement before enrolling.`);
      if (entry.input.signingSessionToken) {
        const session = await zite.agreementSigningSessions.findOne({ filters: { sessionToken: entry.input.signingSessionToken } });
        if (!session || session.status !== 'Complete' || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new Error(`The QR signing session for ${entry.input.firstName} is missing or expired. Please sign again.`);
        const signatures = JSON.parse(session.studentSignatures || '[]') as Array<{ id: string; name: string; signature: string }>;
        const studentName = `${entry.input.firstName} ${entry.input.lastName}`.trim();
        if (session.guardianSignature !== entry.input.guardianSignature || !signatures.some(saved => saved.id === entry.input.id && saved.name === studentName && saved.signature === entry.input.studentSignature)) throw new Error(`The QR signatures for ${entry.input.firstName} do not match this registration. Please sign again.`);
      }
    }

    const enrollment = await zite.enrollments.create({ record: {
      guardianName: data.guardianName, familyEmail, phone: data.phone || null, emergencyContactName: null, emergencyContactPhone: null,
      agreementSigned: true, submissionId: data.submissionId, status: 'Enrolled', source: 'Form', confirmationEmailSent: false,
      familyAccount: familyAccountId ?? null, staffNotes: null,
    } });
    const learnerRecords: Array<typeof allLearners.records[number]> = [];
    const agreementFiles: Array<{ url: string; filename: string }> = [];
    const signedAt = new Date().toISOString();
    for (const entry of checked) {
      let row = entry.existing;
      let agreement = signedPdf(row);
      if (!agreement && !row?.agreementSignedAt) agreement = await createAgreementPdf(entry.input, { name: data.guardianName, relationship: data.guardianRelationship }, entry.courseName, signedAt);
      const currentCourses = ids(row?.course);
      const currentEnrollments = ids(row?.enrollment);
      const files = row?.studentFiles ?? [];
      const patch = {
        learnerName: `${entry.input.firstName} ${entry.input.lastName}`.trim(), firstName: entry.input.firstName, lastName: entry.input.lastName,
        learnerEmail: entry.input.email.trim().toLowerCase(), grade: entry.input.grade,
        course: [...new Set([...currentCourses, entry.course.id])], enrollment: [...new Set([...currentEnrollments, enrollment.id])],
        parentAccount: familyAccountId ?? null, enrollmentCode: entry.enrollmentKey, eligibilityResult: 'Eligible',
        agreementSignedAt: row?.agreementSignedAt ?? signedAt,
        ...(agreement?.url && !files.some(file => file.url === agreement.url) ? { studentFiles: [...files, agreement] } : {}),
      };
      if (row) {
        await zite.learners.update({ id: row.id, record: patch });
        const updated = await zite.learners.findOne({ id: row.id });
        if (!updated) throw new Error('A student record could not be refreshed after enrollment.');
        row = updated;
      } else {
        row = await zite.learners.create({ record: {
          learnerName: patch.learnerName, firstName: patch.firstName, lastName: patch.lastName, learnerEmail: patch.learnerEmail,
          dateOfBirth: null, gender: null, age: null, grade: patch.grade, course: patch.course, eligibilityResult: patch.eligibilityResult,
          enrollmentCode: patch.enrollmentCode, inLms: false, enrollment: patch.enrollment, parentAccount: familyAccountId ?? null,
          studentFiles: agreement?.url ? [agreement] : [], agreementSignedAt: signedAt,
        } });
      }
      learnerRecords.push(row);
      agreementFiles.push(agreement ?? { url: '', filename: '' });
    }

    const serviceToken = process.env.ZITE_MOODLE_REST_TOKEN;
    const accountCache = new Map<string, Promise<MoodleAccess>>();
    const enrolledPairs = new Set<string>();
    const moodleResults: MoodleAccess[] = [];
    for (const entry of checked) {
      if (!serviceToken || !Number.isInteger(Number(entry.course.moodleCourseId)) || Number(entry.course.moodleCourseId) <= 0) {
        await reportIssue('Moodle enrollment fell back to a course key', 'Moodle fallback', `${entry.input.firstName} ${entry.input.lastName} · ${entry.courseName} · Moodle service or course ID is not configured.`, learnerRecords[checked.indexOf(entry)]?.id);
        moodleResults.push({ username: entry.input.email.toLowerCase(), created: false, enrolled: false });
        continue;
      }
      try {
        const email = entry.input.email.trim().toLowerCase();
        let accountPromise = accountCache.get(email);
        if (!accountPromise) { accountPromise = getOrCreateMoodleUser(entry.input, serviceToken); accountCache.set(email, accountPromise); }
        const account = await accountPromise;
        const pair = `${account.userId}:${entry.course.moodleCourseId}`;
        if (account.userId && entry.existing?.inLms && ids(entry.existing.course).includes(entry.course.id)) enrolledPairs.add(pair);
        if (account.userId && !enrolledPairs.has(pair)) {
          await moodleCall(serviceToken, 'enrol_manual_enrol_users', { 'enrolments[0][roleid]': '5', 'enrolments[0][userid]': String(account.userId), 'enrolments[0][courseid]': String(entry.course.moodleCourseId) });
          enrolledPairs.add(pair);
        }
        const result = { ...account, enrolled: Boolean(account.userId && enrolledPairs.has(pair)) };
        moodleResults.push(result);
        const row = learnerRecords[checked.indexOf(entry)];
        await zite.learners.update({ id: row.id, record: { inLms: result.enrolled, ...(result.userId ? { moodleUserId: result.userId, moodleRosterKey: `${result.userId}:${entry.course.moodleCourseId}` } : {}) } });
      } catch (error) {
        console.error('Moodle account/course setup failed', error);
        await reportIssue('Moodle account or course setup failed', 'Moodle error', `${entry.input.firstName} ${entry.input.lastName} · ${entry.courseName} · ${error instanceof Error ? error.message : 'Moodle setup failed.'}`, learnerRecords[checked.indexOf(entry)]?.id);
        moodleResults.push({ username: entry.input.email.toLowerCase(), created: false, enrolled: false });
      }
    }

    for (let index = 0; index < learnerRecords.length; index++) {
      try {
        const record = learnerRecords[index];
        const agreement = agreementFiles[index];
        if (agreement.url) {
          const copied = await syncAgreement(record, checked[index].courseName);
          await zite.learners.update({ id: record.id, record: { agreementOneDriveLink: copied.url, agreementSyncedAt: new Date().toISOString() } });
        }
      } catch (error) {
        await reportIssue('Signed agreement could not be copied to OneDrive', 'OneDrive sync', `${learnerRecords[index].learnerName ?? learnerRecords[index].id}: ${error instanceof Error ? error.message : 'OneDrive copy failed.'}`, learnerRecords[index].id);
      }
    }
    await zite.auditLogs.bulkCreate({ records: learnerRecords.map((row, index) => ({
      action: checked[index].existing ? 'Student re-enrolled by family' : 'Student registration received', category: 'Student', entityType: 'Learner', entityId: row.id,
      details: `${row.learnerName ?? ''} · ${row.grade ?? ''} · ${checked[index].courseName} · Moodle ${moodleResults[index]?.enrolled ? 'enrolled' : 'fallback key required'}`,
      actor: familyAccountId ?? null, actorEmail: familyEmail,
    })) });

    const resultLearners = learnerRecords.map((row, index) => ({
      id: row.id, name: row.learnerName ?? '', grade: row.grade ?? '', courseName: checked[index].courseName,
      enrollmentCode: checked[index].enrollmentKey, moodleEnrolled: moodleResults[index]?.enrolled ?? false,
      agreementPdfUrl: agreementFiles[index].url,
    }));
    try { await Email.send({ to: 'admin@truelearners.org', subject: 'New TrueLearners family enrollment', body: [{ type: 'text', content: `${data.guardianName} (${familyEmail}) completed an enrollment.\n\n${resultLearners.map(row => `${row.name} · ${row.courseName}`).join('\n')}` }], layout: 'plain' }); }
    catch (error) { console.error('Admin enrollment notification failed', error); await reportIssue('Admin enrollment notification email failed', 'Email failure', error instanceof Error ? error.message : 'Admin notification email failed.'); }
    try {
      const staff = await zite.staffAccess.findAll({ limit: 2000 });
      for (const course of new Map(checked.map(entry => [entry.course.id, entry.course])).values()) {
        const teacherEmails = staff.records.filter(row => row.role === 'Teacher' && row.accessStatus === 'Active' && ids(row.courseAssignments).includes(course.id)).map(row => row.email).filter((value): value is string => Boolean(value));
        const assigned = resultLearners.filter(row => checked.find(entry => entry.courseName === row.courseName)?.course.id === course.id).map(row => `${row.name} · ${row.grade}`).join('\n');
        if (teacherEmails.length && assigned) await Email.send({ to: teacherEmails, subject: `Students enrolled in ${course.courseName}`, body: [{ type: 'text', content: assigned }], layout: 'plain' });
      }
    } catch (error) { console.error('Teacher enrollment notification failed', error); await reportIssue('Teacher enrollment notification email failed', 'Email failure', error instanceof Error ? error.message : 'Teacher notification email failed.'); }

    const accountText = (index: number) => {
      const result = moodleResults[index]; const courseName = resultLearners[index].courseName;
      if (!result) return '';
      if (!result.enrolled) return `Moodle enrollment for ${courseName} could not be completed. Use the fallback course key ${checked[index].enrollmentKey}, or contact ${SUPPORT}.`;
      if (result.created) return `A new Moodle account was created and enrolled in ${courseName}.\nUsername: ${result.username}\nTemporary password: ${result.password}\nSet a new password after the first login.`;
      return `A Moodle account was already found and has been enrolled in ${courseName}.\nUsername: ${result.username}\nUse the password already associated with this account.`;
    };
    const learnerSummary = resultLearners.map((row, index) => `${row.name} — ${row.grade} · ${row.courseName}\n${accountText(index)}\nSigned agreement PDF: ${row.agreementPdfUrl || 'Saved to your student record.'}`).join('\n\n');
    let emailSent = false;
    try {
      const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
      const parentFirst = data.guardianName.trim().split(/\s+/)[0];
      const subject = (template?.subject || `Your TrueLearners enrollment, ${parentFirst}!`).replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName);
      const templateBody = template?.body || 'Hi [Parent First Name],\n\nThank you for enrolling with TrueLearners. Your student account details are below.\n\n[Learner List]\n\nQuestions? Email [Support Email].';
      const body = templateBody.replaceAll('[Parent First Name]', parentFirst).replaceAll('[Parent Name]', data.guardianName).replaceAll('[Support Email]', SUPPORT).replaceAll('[Learner List]', learnerSummary);
      await Email.send({ to: familyEmail, cc: [SUPPORT], subject, logo: { url: LOGO, width: 140, height: 100 }, body: [{ type: 'text', content: body }] });
      emailSent = true;
      await zite.enrollments.update({ id: enrollment.id, record: { confirmationEmailSent: true } });
    } catch (error) { console.error('Family enrollment confirmation failed', error); await reportIssue('Family enrollment confirmation email failed', 'Email failure', `${familyEmail} · ${error instanceof Error ? error.message : 'Family confirmation email failed.'}`); }
    return { enrollmentId: enrollment.id, learners: resultLearners, emailSent };
  });