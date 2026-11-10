import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Updates whether a learner is set up in the LMS',
  inputSchema: z.object({ learnerId: z.string(), inLms: z.boolean() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const staff = requireStaff(context);
    const data = z.object({ learnerId: z.string().min(1), inLms: z.boolean() }).parse(input);
    const learner = await zite.learners.findOne({ id: data.learnerId });
    if (!learner) throw new Error('Learner not found. Refresh the list and try again.');
    if (Boolean(learner.inLms) !== data.inLms) {
      await zite.learners.update({ id: data.learnerId, record: { inLms: data.inLms } });
      await zite.auditLogs.create({ record: { action: data.inLms ? 'Marked learner in LMS' : 'Removed learner from LMS', category: 'Student', entityType: 'Learner', entityId: learner.id, details: learner.learnerName ?? '', actor: staff.id } });
    }
    return { success: true };
  },
});
