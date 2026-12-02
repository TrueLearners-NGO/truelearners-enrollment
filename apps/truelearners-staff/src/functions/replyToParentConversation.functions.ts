import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';
import { reportSystemIssue } from '../lib/issueReporter';
const schema = withEntraToken(z.object({ conversationId: z.string().min(1), reply: z.string().trim().min(1).max(5000) }));
export const replyToParentConversation = publicFn({
  method: 'POST',
  description: 'Replies to a parent conversation from the staff Communications inbox',
})
  .validator(schema)
  .handler(async ({ data: input }) => {
  const staff = await requireStaff(input.entraToken, true); const data = schema.parse(input); const conversation = await zite.parentMessages.findOne({ id: data.conversationId });
  if (!conversation || (!staff.isAdmin && conversation.recipientEmail?.trim().toLowerCase() !== staff.email)) throw new Error('That conversation is not assigned to your staff account.');
  if (conversation.status === 'Closed') throw new Error('This conversation has been closed. Reopen it before replying.');
  try {
    await zite.messageReplies.create({ record: { reply: data.reply, conversation: conversation.id, authorEmail: staff.email, authorRole: staff.role } });
    await zite.parentMessages.update({ id: conversation.id, record: { status: 'Answered', unreadByParent: true, unreadByStaff: false, lastActivityAt: new Date().toISOString() } });
    await zite.auditLogs.create({ record: { action: 'Staff replied to parent conversation', category: 'Communication', entityType: 'Parent Message', entityId: conversation.id, details: conversation.subject ?? '', actor: null, actorEmail: staff.email } });
    return { success: true };
  } catch (error) { await reportSystemIssue('Staff reply could not be saved', 'Staff SIS', error instanceof Error ? error.message : 'Conversation reply save failed.'); throw new Error('Your reply could not be saved. Please try again.'); }
});
