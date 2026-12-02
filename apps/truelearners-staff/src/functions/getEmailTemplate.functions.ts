import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff, DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT , withEntraToken} from '../lib/staffAccess';

export const getEmailTemplate = publicFn({
  method: 'POST',
  description: 'Loads the editable family confirmation email template',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }) => {
    await requireStaff(input.entraToken);
    const row = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
    return { subject: row?.subject ?? DEFAULT_EMAIL_SUBJECT, body: row?.body ?? DEFAULT_EMAIL_BODY };
  });
