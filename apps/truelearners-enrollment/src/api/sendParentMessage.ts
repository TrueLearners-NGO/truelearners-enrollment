import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { ids, requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';

const schema = z.object({ sessionToken: z.string().optional(), learnerId: z.string().min(1), courseId: z.string().min(1), recipientEmail: z.string().email(), recipientType: z.enum(['Admin', 'Teacher']), subject: z.string().trim().min(2).max(200), message: z.string().trim().min(2).max(5000) });
const escapeHtml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const teacherName = (email: string) => {
  const first = email.split('@')[0]?.split(/[._-]/)[0] ?? '';
  return first ? first[0].toUpperCase() + first.slice(1) : 'Teacher';
};

export default createEndpoint({
  description: 'Starts a parent conversation in the staff Communications inbox and emails the recipient',
  inputSchema: schema,
  outputSchema: z.object({ conversationId: z.string(), emailSent: z.boolean() }),
  execute: async ({ input, context }) => {
    const data = schema.parse(input);
    const family = await requirePortalIdentity(context.user, data.sessionToken);
    const learner = family.learners.find(row => row.id === data.learnerId);
    if (!learner || !ids(learner.course).includes(data.courseId)) throw new Error('That student or course is not connected to your family.');
    const course = await zite.courses.findOne({ id: data.courseId });
    if (!course) throw new Error('Course not found.');
    const recipient = data.recipientEmail.trim().toLowerCase();
    if (data.recipientType === 'Admin' && recipient !== 'admin@truelearners.org') throw new Error('The admin recipient is not valid.');
    if (data.recipientType === 'Teacher') {
      const staff = await zite.staffAccess.findAll({ limit: 2000 });
      if (!staff.records.some(row => row.role === 'Teacher' && row.accessStatus === 'Active' && row.email?.trim().toLowerCase() === recipient && ids(row.courseAssignments).includes(data.courseId))) throw new Error('That teacher is not assigned to this student’s course.');
    }
    let created: Awaited<ReturnType<typeof zite.parentMessages.create>>;
    try {
      created = await zite.parentMessages.create({ record: { subject: data.subject, message: data.message, senderEmail: family.familyEmail, recipientEmail: recipient, recipientType: data.recipientType, learner: learner.id, course: data.courseId, status: 'Open', unreadByStaff: true, unreadByParent: false, lastActivityAt: new Date().toISOString() } });
    } catch (error) {
      await reportIssue({ title: 'Parent message could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Message save failed.', learnerId: learner.id });
      throw new Error('Your message could not be saved. Please try again.');
    }
    try {
      await zite.auditLogs.create({ record: { action: 'Parent opened a staff conversation', category: 'Communication', entityType: 'Parent Message', entityId: created.id, details: `${data.subject} · ${recipient} · ${learner.learnerName ?? ''}`, actor: null, actorEmail: family.familyEmail } });
    } catch (error) {
      await reportIssue({ title: 'Parent message audit log could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Conversation was saved but its audit log failed.', learnerId: learner.id });
    }

    let emailSent = false;
    try {
      const staffInboxUrl = 'https://staff.truelearners.org';
      const email = await Email.send({
        to: recipient,
        fromName: 'No Reply: TrueLearners',
        subject: `New family message: ${data.subject}`,
        idempotencyKey: `parent-message-${created.id}`,
        lang: 'en',
        html: `<div style="display:none;max-height:0;overflow:hidden;">A parent sent a message about ${escapeHtml(learner.learnerName)}.</div><h1 style="margin:0 0 12px;font-size:22px;">New family message</h1><p style="margin:0 0 18px;">A parent has started a conversation in the TrueLearners family portal.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-weight:700;">Parent</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e5e7eb;">${escapeHtml(family.guardianName)}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-weight:700;">Student</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e5e7eb;">${escapeHtml(learner.learnerName)}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-weight:700;">Course</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e5e7eb;">${escapeHtml(course.courseName)}</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-weight:700;">Subject</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e5e7eb;">${escapeHtml(data.subject)}</td></tr></table><h2 style="margin:20px 0 8px;font-size:16px;">Message</h2><p style="margin:0 0 22px;white-space:pre-wrap;">${escapeHtml(data.message).replace(/\r?\n/g, '<br>')}</p><div style="text-align:center;padding:8px 0;"><a class="button" href="${escapeHtml(staffInboxUrl)}">Open Staff dashboard</a></div>`,
      });
      emailSent = email.success;
      if (!emailSent) await reportIssue({ title: 'Parent message email could not be sent', source: 'Parent portal', details: `Email delivery returned unsuccessful for conversation ${created.id} to ${recipient}. ${email.warnings?.join('; ') ?? ''}`, learnerId: learner.id });
    } catch (error) {
      await reportIssue({ title: 'Parent message email could not be sent', source: 'Parent portal', details: `Conversation ${created.id} was saved, but email delivery failed for ${recipient}: ${error instanceof Error ? error.message : 'Unknown email error.'}`, learnerId: learner.id });
    }
    return { conversationId: created.id, emailSent };
  },
});
