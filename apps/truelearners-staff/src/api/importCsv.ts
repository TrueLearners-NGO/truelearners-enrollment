import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { requireStaff, gradeNumber, ids, DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, withEntraToken } from '../lib/staffAccess';

const inputSchema = withEntraToken(z.object({ rows: z.array(z.record(z.string(), z.string())).min(1).max(100), sendConfirmation: z.boolean().optional() }));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function get(row: Record<string, string>, key: string) { return (row[key] ?? '').trim(); }
function parseClasses(value: string) { return value.split(/[;,|]/).map(v => v.trim()).filter(Boolean); }
function canonicalGrade(_value: string, number: number) { return number === 0 ? 'Kindergarten' : `Grade ${number}`; }
function normalizedBirth(value: string) {
  const iso = value.split('-').map(Number);
  if (value.length === 10 && iso.length === 3 && iso.every(Number.isFinite)) return value;
  const parts = value.split('/').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isFinite)) return null;
  const [month, day, year] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}
const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
function codeFor(courseName: string, fallback: string) { const name = courseName.trim().toLowerCase(); return name === 'intro to french' ? 'itfTL' : name === 'french 1' ? 'FR1TL' : fallback; }

export default createEndpoint({
  description: 'Imports and validates family and learner registrations from a CSV file',
  inputSchema,
  outputSchema: z.object({ importedFamilies: z.number(), importedLearners: z.number(), skippedRows: z.number(), emailedFamilies: z.number(), errors: z.array(z.string()) }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = inputSchema.parse(input);
    const [courseResult, existingEnrollments, existingLearners, template] = await Promise.all([
      zite.courses.findAll({ limit: 100 }), zite.enrollments.findAll({ limit: 2000 }), zite.learners.findAll({ limit: 2000 }),
      zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } }),
    ]);
    const courses = new Map(courseResult.records.map(c => [c.courseName?.trim().toLowerCase() ?? '', c]));
    const enrollmentParents = new Map(existingEnrollments.records.map(e => [e.id, e.familyEmail?.toLowerCase() ?? '']));
    const known = new Set(existingLearners.records.flatMap(l => ids(l.course).map(courseId => `${ids(l.enrollment).map(id => enrollmentParents.get(id) ?? '').join(',')}|${l.firstName?.toLowerCase()}|${l.lastName?.toLowerCase()}|${l.learnerEmail?.toLowerCase()}|${courseId}`)));
    const validRows: Array<{ row: Record<string, string>; course: typeof courseResult.records[number]; parent: string; learnerName: string; courseId: string; enrollmentKey: string; grade: string }> = [];
    const errors: string[] = [];
    let skippedRows = 0;
    for (let i = 0; i < data.rows.length; i++) {
      const row = data.rows[i];
      const parent = get(row, 'parent_email').toLowerCase();
      const first = get(row, 'child_first_name');
      const last = get(row, 'child_last_name');
      const gradeText = get(row, 'child_grade');
      const gradeValue = gradeNumber(gradeText);
      const selected = parseClasses(get(row, 'selected_classes'));
      if (!emailPattern.test(parent) || !first || !last || gradeValue === null || selected.length === 0) { errors.push(`Row ${i + 2}: add a valid parent_email, learner name, grade, and selected_classes.`); skippedRows++; continue; }
      let rowAdded = false;
      const studentEmail = get(row, 'child_email').toLowerCase();
      for (const name of selected) {
        const course = courses.get(name.toLowerCase());
        const canonicalName = course?.courseName?.trim().toLowerCase() ?? name.toLowerCase();
        const minimumGrade = canonicalName === 'intro to french' ? 3 : canonicalName === 'french 1' ? 6 : Number(course?.minimumGrade ?? 99);
        const availabilityOkay = canonicalName === 'intro to french' || canonicalName === 'french 1' || course?.availability === 'Open';
        if (!course || canonicalName === 'french 2' || !availabilityOkay || gradeValue < minimumGrade || !codeFor(course.courseName ?? '', course.enrollmentKey ?? '')) { errors.push(`Row ${i + 2}: ${name} is not an open course for ${gradeText}.`); skippedRows++; continue; }
        const key = `${parent}|${first.toLowerCase()}|${last.toLowerCase()}|${studentEmail}|${course.id}`;
        const duplicate = known.has(key) || validRows.some(v => v.parent === parent && v.learnerName.toLowerCase() === `${first} ${last}`.toLowerCase() && v.courseId === course.id);
        if (duplicate) { errors.push(`Row ${i + 2}: duplicate ${first} ${last} in ${course.courseName} skipped.`); skippedRows++; continue; }
        known.add(key);
        validRows.push({ row, course, parent, learnerName: `${first} ${last}`, courseId: course.id, enrollmentKey: codeFor(course.courseName ?? '', course.enrollmentKey ?? ''), grade: canonicalGrade(gradeText, gradeValue) });
        rowAdded = true;
      }
      if (!rowAdded && selected.length === 0) skippedRows++;
    }
    if (!validRows.length) return { importedFamilies: 0, importedLearners: 0, skippedRows, emailedFamilies: 0, errors: errors.slice(0, 100) };
    if (validRows.length > 100) throw new Error('This file produces more than 100 learner registrations. Split it into smaller CSV files and import each separately.');
    const parentGroups = new Map<string, typeof validRows>();
    for (const entry of validRows) parentGroups.set(entry.parent, [...(parentGroups.get(entry.parent) ?? []), entry]);
    const groups = [...parentGroups.entries()];
    const enrollmentRecords = groups.map(([email, rows]) => ({ guardianName: `${get(rows[0].row, 'parent_first_name')} ${get(rows[0].row, 'parent_last_name')}`.trim() || email, familyEmail: email, phone: null, emergencyContactName: get(rows[0].row, 'emergency_contact_name') || null, emergencyContactPhone: get(rows[0].row, 'emergency_contact_phone') || null, agreementSigned: ['true', 'yes', '1', 'signed'].includes(get(rows[0].row, 'agreement_signed').toLowerCase()), submissionId: `csv-${crypto.randomUUID()}`, status: 'New', source: 'CSV import', confirmationEmailSent: false, familyAccount: null, staffNotes: null }));
    const createdEnrollments = await zite.enrollments.bulkCreate({ records: enrollmentRecords });
    const enrollmentByEmail = new Map(createdEnrollments.records.map(e => [e.familyEmail?.toLowerCase() ?? '', e]));
    const learnerRecords = validRows.map(entry => {
      const row = entry.row; const birth = get(row, 'child_dob'); const age = Number(get(row, 'child_age'));
      const courseKey = entry.enrollmentKey;
      return { learnerName: entry.learnerName, firstName: get(row, 'child_first_name'), lastName: get(row, 'child_last_name'), learnerEmail: get(row, 'child_email') || null, dateOfBirth: normalizedBirth(birth), gender: get(row, 'child_gender') || null, age: Number.isFinite(age) && age > 0 ? age : null, grade: entry.grade, course: entry.courseId, eligibilityResult: 'Eligible', enrollmentCode: courseKey, inLms: false, enrollment: enrollmentByEmail.get(entry.parent)?.id ?? null };
    });
    const importedLearners = await zite.learners.bulkCreate({ records: learnerRecords });
    await zite.auditLogs.create({ record: { action: 'Imported registrations from CSV', category: 'Application', entityType: 'CSV Import', entityId: createdEnrollments.records[0]?.id ?? '', details: `${createdEnrollments.records.length} families · ${importedLearners.records.length} learners`, actor: null, actorEmail: staff.email } });
    await zite.auditLogs.bulkCreate({ records: importedLearners.records.map((learner, index) => ({ action: 'Student account created', category: 'Student', entityType: 'Learner', entityId: learner.id, details: `${learner.learnerName ?? ''} · imported from CSV for ${get(validRows[index].row, 'parent_email')}`, actor: null, actorEmail: staff.email })) });
    try {
      await Email.send({ to: 'admin@truelearners.org', subject: 'New TrueLearners applications imported', body: [{ type: 'text', content: `${createdEnrollments.records.length} family application(s) and ${importedLearners.records.length} learner(s) were imported from CSV.` }], layout: 'plain' });
      const staffUsers = await zite.staffAccess.findAll({ limit: 2000 });
      for (const course of new Set(validRows.map(entry => entry.course))) {
        const teacherEmails = staffUsers.records.filter(user => user.role === 'Teacher' && user.accessStatus === 'Active' && ids(user.courseAssignments).includes(course.id)).map(user => user.email).filter((email): email is string => Boolean(email));
        const names = validRows.filter(entry => entry.courseId === course.id).map(entry => `${entry.learnerName} · ${entry.grade}`).join('\n');
        if (teacherEmails.length && names) await Email.send({ to: teacherEmails, subject: `New students assigned to ${course.courseName}`, body: [{ type: 'text', content: `New learners have been assigned to your course:\n\n${names}` }], layout: 'plain' });
      }
    } catch (error) { console.error('CSV staff notifications failed', error); }
    let emailedFamilies = 0;
    if (data.sendConfirmation) {
      for (const [email, rows] of groups) {
        const guardianName = `${get(rows[0].row, 'parent_first_name')} ${get(rows[0].row, 'parent_last_name')}`.trim() || email;
        const list = rows.map(r => `**${r.learnerName}** — ${r.grade} · ${r.course.courseName}\nEnrollment code: **${r.enrollmentKey}**\nSave this code and use it when enrolling in ${r.course.courseName}.`).join('\n\n');
        const subject = (template?.subject ?? DEFAULT_EMAIL_SUBJECT).replaceAll('[Parent First Name]', guardianName.split(/\s+/)[0]).replaceAll('[Parent Name]', guardianName);
        const body = (template?.body ?? DEFAULT_EMAIL_BODY).replaceAll('[Parent First Name]', guardianName.split(/\s+/)[0]).replaceAll('[Parent Name]', guardianName).replaceAll('[Support Email]', 'support@truelearners.org').replaceAll('[Learner List]', list);
        try {
          await Email.send({ to: email, cc: ['support@truelearners.org'], subject, logo: { url: LOGO, width: 140, height: 100 }, body: [{ type: 'text', content: body }] });
          emailedFamilies++;
          const enrollment = enrollmentByEmail.get(email);
          if (enrollment) await zite.enrollments.update({ id: enrollment.id, record: { confirmationEmailSent: true } });
        } catch (error) { console.error('Imported registration email failed', error); errors.push(`Confirmation email could not be sent to ${email}.`); }
      }
    }
    return { importedFamilies: createdEnrollments.records.length, importedLearners: learnerRecords.length, skippedRows, emailedFamilies, errors: errors.slice(0, 100) };
  },
});
