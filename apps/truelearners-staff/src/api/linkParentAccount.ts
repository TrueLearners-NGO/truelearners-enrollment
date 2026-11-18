import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireAdmin, withEntraToken } from '../lib/staffAccess';

const schema = withEntraToken(z.object({ learnerId: z.string().min(1), parentUserId: z.string().nullable() }));
export default createEndpoint({
  description: 'Links a student to the parent family account and records the change',
  inputSchema: schema,
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireAdmin(input.entraToken);
    const data = schema.parse(input);
    const learner = await zite.learners.findOne({ id: data.learnerId });
    if (!learner) throw new Error('Student not found. Refresh the roster and try again.');
    let parentEmail = '';
    if (data.parentUserId) {
      const { records } = await zite.auth.findAllUsers({ appIds: ['tgrpnysk3g', 'p5fpga8xkj'], limit: 2000 });
      const parent = records.find(user => user.id === data.parentUserId);
      if (!parent) throw new Error('Choose a parent account that has signed in to the family portal.');
      parentEmail = parent.email;
    }
    const previous = Array.isArray(learner.parentAccount) ? learner.parentAccount[0] : learner.parentAccount;
    await zite.learners.update({ id: learner.id, record: { parentAccount: data.parentUserId } });
    await zite.auditLogs.create({ record: {
      action: data.parentUserId ? 'Linked student to parent account' : 'Removed student parent account link',
      category: 'Student', entityType: 'Learner', entityId: learner.id,
      details: `${learner.learnerName ?? learner.id}: ${previous ?? 'not linked'} → ${data.parentUserId ?? 'not linked'}${parentEmail ? ` (${parentEmail})` : ''}`,
      actor: null, actorEmail: staff.email,
    } });
    return { success: true };
  },
});
