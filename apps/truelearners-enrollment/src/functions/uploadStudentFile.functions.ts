import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const schema = z.object({ sessionToken: z.string().optional(), learnerId: z.string().min(1), url: z.string().url().max(2000), filename: z.string().trim().min(1).max(255) });
export const uploadStudentFile = publicFn({
  method: 'POST',
  description: 'Adds a parent-uploaded document to their student’s file record',
})
  .validator(schema)
  .handler(async ({ data: input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken); const learner = family.learners.find(row => row.id === data.learnerId);
  if (!learner) throw new Error('That student is not connected to your family.');
  if (!/^https:\/\/(uploads\.zite\.com|eu-uploads\.zite\.com)\//.test(data.url)) throw new Error('The uploaded file link is not valid. Upload the document again.');
  try {
    const files = learner.studentFiles ?? [];
    await zite.learners.update({ id: learner.id, record: { studentFiles: [...files, { url: data.url, filename: data.filename }] } });
    await zite.auditLogs.create({ record: { action: 'Parent uploaded a student document', category: 'Student', entityType: 'Learner', entityId: learner.id, details: data.filename, actor: null, actorEmail: family.familyEmail } });
    return { success: true };
  } catch (error) { await reportIssue({ title: 'Parent document upload could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'File metadata save failed.', learnerId: learner.id }); throw new Error('The file uploaded, but it could not be attached to the student record. Please try again.'); }
});
