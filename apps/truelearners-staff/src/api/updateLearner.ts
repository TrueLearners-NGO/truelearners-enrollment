import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

const schema = withEntraToken(z.object({ learnerId: z.string().min(1), firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100), learnerEmail: z.string().trim().email().or(z.literal('')), grade: z.enum(['Kindergarten', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12']) }));
export default createEndpoint({
  description: 'Updates learner contact and grade information with an audit record',
  inputSchema: schema,
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = schema.parse(input);
    const learner = await zite.learners.findOne({ id: data.learnerId });
    if (!learner) throw new Error('Learner not found. Refresh the roster and try again.');
    const learnerName = `${data.firstName} ${data.lastName}`.trim();
    const changes = [`Name: ${learner.learnerName ?? ''} → ${learnerName}`, `Grade: ${learner.grade ?? ''} → ${data.grade}`, `Email: ${learner.learnerEmail ?? ''} → ${data.learnerEmail || '(blank)'}`].join('\n');
    await zite.learners.update({ id: data.learnerId, record: { firstName: data.firstName, lastName: data.lastName, learnerName, learnerEmail: data.learnerEmail || null, grade: data.grade } });
    await zite.auditLogs.create({ record: { action: 'Updated learner information', category: 'Student', entityType: 'Learner', entityId: data.learnerId, details: changes, actor: null, actorEmail: staff.email } });
    return { success: true };
  },
});
