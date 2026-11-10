import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';

export default createEndpoint({
  description: 'Saves a registration to a returning family account',
  authenticated: true,
  inputSchema: z.object({ submissionId: z.string().min(8) }),
  outputSchema: z.object({ saved: z.boolean() }),
  execute: async ({ input, context }) => {
    const data = z.object({ submissionId: z.string().min(8) }).parse(input);
    const email = context.user?.email?.trim().toLowerCase();
    if (!email) throw new Error('Sign in to save your family details.');
    const enrollment = await zite.enrollments.findOne({ filters: { submissionId: data.submissionId } });
    if (!enrollment || enrollment.familyEmail?.toLowerCase() !== email) throw new Error('This registration does not match the signed-in family email.');
    await zite.enrollments.update({ id: enrollment.id, record: { familyAccount: context.user.id } });
    return { saved: true };
  },
});
