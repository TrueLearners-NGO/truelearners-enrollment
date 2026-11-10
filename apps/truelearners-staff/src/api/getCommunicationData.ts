import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Loads reusable communication templates and sent-message history',
  inputSchema: z.object({}),
  outputSchema: z.object({ templates: z.array(z.any()), messages: z.array(z.any()) }),
  execute: async ({ context }) => {
    requireStaff(context);
    const [templates, messages] = await Promise.all([
      zite.communicationTemplates.findAll({ sort: [{ field: 'updatedAt', direction: 'desc' }], limit: 200 }),
      zite.sentMessages.findAll({ sort: [{ field: 'sentAt', direction: 'desc' }], limit: 100 }),
    ]);
    return { templates: templates.records, messages: messages.records };
  },
});
