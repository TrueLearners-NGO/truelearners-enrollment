import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';

const schema = withEntraToken(z.object({ learnerId: z.string().min(1), url: z.string().url(), filename: z.string().trim().min(1).max(255) }));
export default createEndpoint({
  description: 'Adds a file to a learner’s SIS record',
  inputSchema: schema,
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = schema.parse(input);
    const url = new URL(data.url);
    if (url.protocol !== 'https:') throw new Error('Only secure HTTPS file links can be saved.');
    const learner = await zite.learners.findOne({ id: data.learnerId });
    if (!learner) throw new Error('Student not found. Refresh the roster and try again.');
    const existing = Array.isArray(learner.studentFiles) ? learner.studentFiles : learner.studentFiles ? [learner.studentFiles] : [];
    if (!existing.some(file => file.url === data.url)) {
      await zite.learners.update({ id: learner.id, record: { studentFiles: [...existing, { url: data.url, filename: data.filename }] } });
      await zite.auditLogs.create({ record: { action: 'Added student file', category: 'Student', entityType: 'Learner', entityId: learner.id, details: `${data.filename} · ${learner.learnerName ?? ''}`, actor: null, actorEmail: staff.email } });
    }
    return { success: true };
  },
});
