import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { requireStaff, ids , withEntraToken} from '../lib/staffAccess';

const schema = withEntraToken(z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(10000), audience: z.enum(['All families', 'Course families', 'Individual']), courseId: z.string().optional(), enrollmentId: z.string().optional(), learnerId: z.string().optional(), includeLearnerEmails: z.boolean().default(true), includeGuardianEmails: z.boolean().default(true) }));
export default createEndpoint({
  description: 'Emails an announcement to selected TrueLearners families and records delivery',
  inputSchema: schema,
  outputSchema: z.object({ sent: z.boolean(), recipientCount: z.number(), messageId: z.string() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = schema.parse(input);
    if (!data.includeLearnerEmails && !data.includeGuardianEmails) throw new Error('Choose at least one recipient type.');
    if (data.audience === 'Course families' && !data.courseId) throw new Error('Choose a course for this announcement.');
    if (data.audience === 'Individual' && Boolean(data.enrollmentId) === Boolean(data.learnerId)) throw new Error('Choose one family or one student for this message.');
    const [enrollmentsResult, learnersResult] = await Promise.all([
      zite.enrollments.findAll({ limit: 2000 }), zite.learners.findAll({ limit: 2000 }),
    ]);
    const selectedLearner = data.learnerId ? learnersResult.records.find(row => row.id === data.learnerId) : undefined;
    if (data.learnerId && !selectedLearner) throw new Error('That student was not found.');
    const eligibleEnrollments = enrollmentsResult.records.filter(row => row.status !== 'Cancelled' && (data.audience !== 'Individual' || (data.enrollmentId ? row.id === data.enrollmentId : ids(row.learners).includes(data.learnerId!) || ids(selectedLearner?.enrollment).includes(row.id))));
    const learnerRows = learnersResult.records.filter(learner => {
      const belongs = eligibleEnrollments.some(row => ids(row.learners).includes(learner.id) || ids(learner.enrollment).includes(row.id));
      return belongs && (data.audience !== 'Course families' || ids(learner.course).includes(data.courseId!)) && (data.audience !== 'Individual' || !data.learnerId || learner.id === data.learnerId);
    });
    const matchedEnrollmentIds = new Set(learnerRows.flatMap(learner => ids(learner.enrollment)));
    const enrollmentRows = data.audience === 'Course families' ? eligibleEnrollments.filter(row => matchedEnrollmentIds.has(row.id) || learnerRows.some(learner => ids(row.learners).includes(learner.id))) : eligibleEnrollments;
    if (data.audience === 'Individual' && !enrollmentRows.length) throw new Error('That family registration was not found.');
    const recipients = new Set<string>();
    if (data.includeGuardianEmails) enrollmentRows.forEach(row => { if (row.familyEmail) recipients.add(row.familyEmail.trim().toLowerCase()); });
    if (data.includeLearnerEmails) learnerRows.forEach(row => { if (row.learnerEmail) recipients.add(row.learnerEmail.trim().toLowerCase()); });
    if (!recipients.size) throw new Error('No email addresses are available for the selected audience.');
    const recipientList = [...recipients].filter(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    if (!recipientList.length) throw new Error('No valid email addresses are available for the selected audience.');
    let delivery: { success: boolean; messageId: string };
    try {
      delivery = await Email.send({ to: recipientList[0], bcc: recipientList.slice(1), subject: data.subject, body: [{ type: 'text', content: data.body }], layout: 'plain' });
    } catch (error) {
      await zite.sentMessages.create({ record: { subject: data.subject, body: data.body, audience: data.audience, course: data.courseId || null, recipients: recipientList.join('\n'), recipientCount: recipientList.length, deliveryStatus: 'Failed', providerMessageId: null, sentBy: null, sentByEmail: staff.email } });
      throw new Error(error instanceof Error ? `Email could not be sent. ${error.message}` : 'Email could not be sent. Please try again.');
    }
    const saved = await zite.sentMessages.create({ record: { subject: data.subject, body: data.body, audience: data.audience, course: data.courseId || null, recipients: recipientList.join('\n'), recipientCount: recipientList.length, deliveryStatus: 'Sent', providerMessageId: delivery.messageId, sentBy: null, sentByEmail: staff.email } });
    await zite.auditLogs.create({ record: { action: 'Sent communication', category: 'Communication', entityType: 'Sent Message', entityId: saved.id, details: `${data.subject} · ${recipientList.length} recipients`, actor: null, actorEmail: staff.email } });
    return { sent: true, recipientCount: recipientList.length, messageId: delivery.messageId };
  },
});
