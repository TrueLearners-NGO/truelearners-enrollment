import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';

export default createEndpoint({
  description: 'Marks one family conversation as read when the parent opens it',
  inputSchema: z.object({ sessionToken: z.string().optional(), conversationId: z.string().min(1) }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const family = await requirePortalIdentity(context.user, input.sessionToken);
    const conversation = await zite.parentMessages.findOne({ id: input.conversationId });
    if (!conversation || conversation.senderEmail?.trim().toLowerCase() !== family.familyEmail) {
      throw new Error('That conversation is not available to this family.');
    }
    if (conversation.unreadByParent) {
      await zite.parentMessages.update({ id: conversation.id, record: { unreadByParent: false } });
    }
    return { success: true };
  },
});
