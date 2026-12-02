import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const schema = z.object({ sessionToken: z.string().optional(), conversationId: z.string().min(1), reply: z.string().trim().min(1).max(5000) });
export const replyToConversation = publicFn({
  method: 'POST',
  description: 'Adds a parent reply to a family conversation',
})
  .validator(schema)
  .handler(async ({ data: input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken); const conversation = await zite.parentMessages.findOne({ id: data.conversationId });
  if (!conversation || conversation.senderEmail?.trim().toLowerCase() !== family.familyEmail) throw new Error('That conversation is not available to this family.');
  if (conversation.status === 'Closed') throw new Error('This conversation is closed. Start a new message if you still need help.');
  try {
    await zite.messageReplies.create({ record: { reply: data.reply, conversation: conversation.id, authorEmail: family.familyEmail, authorRole: 'Parent' } });
    await zite.parentMessages.update({ id: conversation.id, record: { status: 'Open', unreadByStaff: true, unreadByParent: false, lastActivityAt: new Date().toISOString() } });
    return { success: true };
  } catch (error) { await reportIssue({ title: 'Parent reply could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Conversation reply save failed.' }); throw new Error('Your reply could not be saved. Please try again.'); }
});
