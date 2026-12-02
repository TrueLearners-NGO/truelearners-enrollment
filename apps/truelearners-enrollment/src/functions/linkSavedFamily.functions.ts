import { z } from 'zod/v3';
import { signedInFn } from 'zitejs/start';
import { zite } from 'zitejs/db';

export const linkSavedFamily = signedInFn({
  method: 'POST',
  description: 'Saves a registration to a returning family account',
})
  .validator(z.object({ submissionId: z.string().min(8) }))
  .handler(async ({ data: input, context }) => {
    const data = z.object({ submissionId: z.string().min(8) }).parse(input);
    const email = context.user?.email?.trim().toLowerCase();
    if (!email) throw new Error('Sign in to save your family details.');
    const enrollment = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (!enrollment || enrollment.familyEmail?.toLowerCase() !== email) throw new Error('This registration does not match the signed-in family email.');
    await zite.enrollments.update({ id: enrollment.id, record: { familyAccount: context.user.id } });
    return { saved: true };
  });
