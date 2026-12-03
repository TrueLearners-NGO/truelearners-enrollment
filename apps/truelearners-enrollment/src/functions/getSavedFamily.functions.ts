import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { requirePortalIdentity, getPortalEmailFromSession } from '../lib/portalAccess';

export const getSavedFamily = publicFn({
  method: 'POST',
  description: 'Loads the signed-in family profile and linked students for returning visits',
})
  .validator(z.object({ sessionToken: z.string().optional() }))
  .handler(async ({ data: input, context }) => {
    const email = context.user?.email?.trim().toLowerCase() || (input.sessionToken ? await getPortalEmailFromSession(input.sessionToken) : '');
    if (!email && !context.user) return { studentAccount: false, familyEmail: '', family: null };
    try {
      const family = await requirePortalIdentity(context.user, input.sessionToken);
      return { studentAccount: false, familyEmail: family.familyEmail, family: {
        guardianName: family.guardianName,
        familyEmail: family.familyEmail,
        phone: family.enrollments[0]?.phone ?? '',
        learners: family.learners.map(row => ({
          id: row.id,
          firstName: row.firstName ?? '',
          lastName: row.lastName ?? '',
          email: row.learnerEmail ?? '',
          grade: nextGrade(row.grade),
          agreementOnFile: Boolean(row.agreementSignedAt || (row.studentFiles ?? []).some(file => /signed-agreement/i.test(file.filename || file.originalName || ''))),
        })),
      } };
    } catch {
      // A learner email can also belong to a parent. Without an enrollment link, offer registration instead of blocking them as a student.
      return { studentAccount: false, familyEmail: email, family: null };
    }
  });

function nextGrade(value?: string) {
  const text = (value ?? '').trim().toLowerCase();
  if (text === 'kindergarten' || text === 'k') return 'Grade 1';
  const match = text.match(/^(?:grade\s*)?(\d{1,2})/);
  return match ? `Grade ${Math.min(12, Number(match[1]) + 1)}` : '';
}
