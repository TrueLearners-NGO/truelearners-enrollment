import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requirePortalIdentity, getPortalEmailFromSession, ids } from '../lib/portalAccess';

const outputSchema = z.object({ studentAccount: z.boolean(), family: z.object({
  guardianName: z.string(), familyEmail: z.string(), phone: z.string(),
  learners: z.array(z.object({ id: z.string(), firstName: z.string(), lastName: z.string(), email: z.string(), grade: z.string(), agreementOnFile: z.boolean() })),
}).nullable() });
function nextGrade(value?: string) {
  const text = (value ?? '').trim().toLowerCase();
  if (text === 'kindergarten' || text === 'k') return 'Grade 1';
  const match = text.match(/^(?:grade\s*)?(\d{1,2})/);
  return match ? `Grade ${Math.min(12, Number(match[1]) + 1)}` : '';
}

export const getSavedFamily = publicFn({
  method: 'POST',
  description: 'Loads the signed-in family profile and linked students for registration or returning visits',
})
  .validator(z.object({ sessionToken: z.string().optional() }))
  .handler(async ({ data: input, context }) => {
    if (!context.user && input.sessionToken) {
      const email = await getPortalEmailFromSession(input.sessionToken);
      try {
        const family = await requirePortalIdentity(undefined, input.sessionToken);
        return { studentAccount: false, familyEmail: family.familyEmail, family: {
          guardianName: family.guardianName,
          familyEmail: family.familyEmail,
          phone: family.enrollments[0]?.phone ?? '',
          learners: family.learners.map(row => ({
            id: row.id, firstName: row.firstName ?? '', lastName: row.lastName ?? '',
            email: row.learnerEmail ?? '', grade: nextGrade(row.grade),
            agreementOnFile: Boolean(row.agreementSignedAt || (row.studentFiles ?? []).some(file => /signed-agreement/i.test(file.filename || file.originalName || ''))),
          })),
        } };
      } catch (error) {
        const { records } = await zite.learners.findAll({ limit: 2000 });
        const studentAccount = records.some(row => row.learnerEmail?.trim().toLowerCase() === email);
        return { studentAccount, familyEmail: email, family: null };
      }
    }
    if (!context.user) return { studentAccount: false, familyEmail: '', family: null };
    const user = context.user;
    const [enrollmentResult, learnerResult] = await Promise.all([
      zite.enrollments.findAll({ limit: 2000 }),
      zite.learners.findAll({ limit: 2000 }),
    ]);
    const email = user.email.trim().toLowerCase();
    const directlyLinkedLearners = learnerResult.records.filter(row => ids(row.parentAccount).includes(user.id));
    const linkedEnrollmentIds = new Set(directlyLinkedLearners.flatMap(row => ids(row.enrollment)));
    const enrollments = enrollmentResult.records.filter(row => row.status !== 'Cancelled' && (
      ids(row.familyAccount).includes(user.id) || row.familyEmail?.trim().toLowerCase() === email || linkedEnrollmentIds.has(row.id)
    )).sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
    const enrollmentIds = new Set(enrollments.map(row => row.id));
    const learners = learnerResult.records.filter(row => {
      const linkedParents = ids(row.parentAccount);
      const linkedToEnrollment = ids(row.enrollment).some(id => enrollmentIds.has(id)) || enrollments.some(enrollment => ids(enrollment.learners).includes(row.id));
      return linkedParents.includes(user.id) || linkedToEnrollment;
    });
    if (!enrollments.length && !learners.length) {
      const studentAccount = learnerResult.records.some(row => row.learnerEmail?.trim().toLowerCase() === email);
      return { studentAccount, familyEmail: email, family: null };
    }
    const latest = enrollments[0];
    const uniqueLearners = [...new Map(learners.map(row => [row.id, row])).values()];
    return { studentAccount: false, familyEmail: email, family: {
      guardianName: latest?.guardianName ?? [user.firstName, user.lastName].filter(Boolean).join(' '),
      familyEmail: email,
      phone: latest?.phone ?? '',
      learners: uniqueLearners.map(row => ({
        id: row.id, firstName: row.firstName ?? '', lastName: row.lastName ?? '',
        email: row.learnerEmail ?? '', grade: nextGrade(row.grade),
        agreementOnFile: Boolean(row.agreementSignedAt || (row.studentFiles ?? []).some(file => /signed-agreement/i.test(file.filename || file.originalName || ''))),
      })),
    } };
  });
