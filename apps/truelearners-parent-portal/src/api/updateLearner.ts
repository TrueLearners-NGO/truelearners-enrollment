import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const schema = z.object({ sessionToken: z.string().optional(), learnerId: z.string().min(1), firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100), learnerEmail: z.string().trim().email().or(z.literal('')), grade: z.enum(['Kindergarten','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5','Grade 6','Grade 7','Grade 8','Grade 9','Grade 10','Grade 11','Grade 12']), dateOfBirth: z.string().max(10), gender: z.string().trim().max(60) });
export default createEndpoint({ description: 'Updates one of the signed-in family’s student profiles', inputSchema: schema, outputSchema: z.object({ success: z.boolean() }), execute: async ({ input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken); const learner = family.learners.find(row => row.id === data.learnerId);
  if (!learner) throw new Error('That student is not connected to your family.');
  try {
    const learnerName = `${data.firstName} ${data.lastName}`;
    await zite.learners.update({ id: learner.id, record: { firstName: data.firstName, lastName: data.lastName, learnerName, learnerEmail: data.learnerEmail || null, grade: data.grade, dateOfBirth: data.dateOfBirth || null, gender: data.gender || null } });
    await zite.auditLogs.create({ record: { action: 'Parent updated student information', category: 'Student', entityType: 'Learner', entityId: learner.id, details: `${learner.learnerName ?? ''} → ${learnerName}; grade ${learner.grade ?? ''} → ${data.grade}`, actor: null, actorEmail: family.familyEmail } });
    return { success: true };
  } catch (error) { await reportIssue({ title: 'Parent student information could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Student profile save failed.', learnerId: learner.id }); throw new Error('Student information could not be saved. Please try again.'); }
} });
