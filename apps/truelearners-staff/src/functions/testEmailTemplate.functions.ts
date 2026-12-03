import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { sendTransactionalEmail } from '../lib/email.server';
import { zite } from 'zitejs/db';
import { requireStaff, DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT , withEntraToken} from '../lib/staffAccess';

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;');

export const testEmailTemplate = publicFn({
  method: 'POST',
  description: 'Sends the sample parent email to the signed-in staff member',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken);
    const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
    const subject = (template?.subject ?? DEFAULT_EMAIL_SUBJECT).replaceAll('[Parent First Name]', 'Maria').replaceAll('[Parent Name]', 'Maria Lopez');
    const body = (template?.body ?? DEFAULT_EMAIL_BODY).replaceAll('[Parent First Name]', 'Maria').replaceAll('[Parent Name]', 'Maria Lopez').replaceAll('[Support Email]', 'support@truelearners.org').replaceAll('[Learner List]', '**Avery Lopez** — Grade 4 · Intro to French\nMoodle account created\nUsername: avery@example.com\nTemporary password: [sample only]\nSet a new password after your first login.');
    const followup = 'Click Log in to access Moodle. Sample credentials are for preview only; do not use them to sign in.';
    await sendTransactionalEmail({
      to: staff.email,
      fromName: 'TrueLearners',
      subject: `[TEST] ${subject}`,
      logo: { url: 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png', width: 140, height: 100 },
      text: `${body}\n\nGo to the main website: https://truelearners.org\n\n${followup}`,
      html: `<p style="margin:0 0 18px;white-space:pre-wrap;">${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p><p style="text-align:center;margin:20px 0;"><a class="button" href="https://truelearners.org">Go to the main website</a></p><p style="margin:0;">${escapeHtml(followup)}</p>`,
      layout: 'formatted',
    });
    return { success: true };
  });
