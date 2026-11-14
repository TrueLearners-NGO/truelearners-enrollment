import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Loads the editable family confirmation email template',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ subject: z.string(), body: z.string() }),
  execute: async ({ input }) => {
    await requireStaff(input.entraToken);
    const row = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
    return { subject: row?.subject ?? DEFAULT_EMAIL_SUBJECT, body: row?.body ?? DEFAULT_EMAIL_BODY };
  },
});
