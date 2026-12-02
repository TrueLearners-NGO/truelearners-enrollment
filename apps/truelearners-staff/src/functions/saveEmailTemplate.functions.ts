import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff, DEFAULT_EMAIL_BODY , withEntraToken} from '../lib/staffAccess';

const schema = withEntraToken(z.object({ subject: z.string().min(1).max(180), body: z.string().min(1).max(12000) }));
export const saveEmailTemplate = publicFn({
  method: 'POST',
  description: 'Saves the parent registration email template',
})
  .validator(schema)
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = schema.parse(input);
    if (!data.body.includes('[Learner List]')) throw new Error('Keep [Learner List] in the message so each learner’s Moodle login details or fallback course key can be included.');
    if (!data.body.includes('[Support Email]') || !data.body.toLowerCase().includes('french 2 is available on demand')) throw new Error('Keep [Support Email] and the French 2 on-demand note in the family message.');
    const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
    if (template) await zite.emailTemplates.update({ id: template.id, record: { subject: data.subject, body: data.body } });
    else await zite.emailTemplates.create({ record: { templateName: 'Family confirmation', subject: data.subject, body: data.body || DEFAULT_EMAIL_BODY } });
    await zite.auditLogs.create({ record: { action: 'Updated family confirmation email template', category: 'Communication', entityType: 'Email Template', entityId: template?.id ?? '', details: data.subject, actor: null, actorEmail: staff.email } });
    return { success: true };
  });
