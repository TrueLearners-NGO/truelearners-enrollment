import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { ids, requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const schema = z.object({ sessionToken: z.string().optional(), learnerId: z.string().min(1), courseId: z.string().min(1), recipientEmail: z.string().email(), recipientType: z.enum(['Admin','Teacher']), subject: z.string().trim().min(2).max(200), message: z.string().trim().min(2).max(5000) });
export default createEndpoint({ description: 'Starts a parent conversation in the staff Communications inbox', inputSchema: schema, outputSchema: z.object({ conversationId: z.string() }), execute: async ({ input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken); const learner = family.learners.find(row => row.id === data.learnerId);
  if (!learner || !ids(learner.course).includes(data.courseId)) throw new Error('That student or course is not connected to your family.');
  const course = await zite.courses.findOne({ id: data.courseId }); if (!course) throw new Error('Course not found.');
  const recipient = data.recipientEmail.trim().toLowerCase();
  if (data.recipientType === 'Admin' && recipient !== 'admin@truelearners.org') throw new Error('The admin recipient is not valid.');
  if (data.recipientType === 'Teacher') {
    const staff = await zite.staffAccess.findAll({ limit: 2000 });
    if (!staff.records.some(row => row.role === 'Teacher' && row.accessStatus === 'Active' && row.email?.trim().toLowerCase() === recipient && ids(row.courseAssignments).includes(data.courseId))) throw new Error('That teacher is not assigned to this student’s course.');
  }
  try {
    const created = await zite.parentMessages.create({ record: { subject: data.subject, message: data.message, senderEmail: family.familyEmail, recipientEmail: recipient, recipientType: data.recipientType, learner: learner.id, course: data.courseId, status: 'Open', unreadByStaff: true, unreadByParent: false, lastActivityAt: new Date().toISOString() } });
    await zite.auditLogs.create({ record: { action: 'Parent opened a staff conversation', category: 'Communication', entityType: 'Parent Message', entityId: created.id, details: `${data.subject} · ${recipient} · ${learner.learnerName ?? ''}`, actor: null, actorEmail: family.familyEmail } });
    return { conversationId: created.id };
  } catch (error) { await reportIssue({ title: 'Parent message could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Message save failed.', learnerId: learner.id }); throw new Error('Your message could not be saved. Please try again.'); }
} });
