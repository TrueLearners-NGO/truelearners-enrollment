import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';

export const markConversationRead = publicFn({
  method: 'POST',
  description: 'Marks one family conversation as read when the parent opens it',
})
  .validator(z.object({ sessionToken: z.string().optional(), conversationId: z.string().min(1) }))
  .handler(async ({ data: input, context }) => {
    const family = await requirePortalIdentity(context.user, input.sessionToken);
    const conversation = await zite.parentMessages.findOne({ id: input.conversationId });
    if (!conversation || conversation.senderEmail?.trim().toLowerCase() !== family.familyEmail) {
      throw new Error('That conversation is not available to this family.');
    }
    if (conversation.unreadByParent) {
      await zite.parentMessages.update({ id: conversation.id, record: { unreadByParent: false } });
    }
    return { success: true };
  });
