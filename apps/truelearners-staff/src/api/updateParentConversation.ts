import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';
const schema = withEntraToken(z.object({ conversationId: z.string().min(1), status: z.enum(['Open','Answered','Closed']) }));
export default createEndpoint({ description: 'Changes the status of a parent conversation', inputSchema: schema, outputSchema: z.object({ success: z.boolean() }), execute: async ({ input }) => {
  const staff = await requireStaff(input.entraToken, true); const data = schema.parse(input); const row = await zite.parentMessages.findOne({ id: data.conversationId });
  if (!row || (!staff.isAdmin && row.recipientEmail?.trim().toLowerCase() !== staff.email)) throw new Error('That conversation is not assigned to your staff account.');
  await zite.parentMessages.update({ id: row.id, record: { status: data.status, unreadByStaff: false, lastActivityAt: new Date().toISOString() } });
  return { success: true };
} });
