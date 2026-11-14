import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { Email } from 'zitejs/email';
import { zite } from 'zitejs/db';
import { requireStaff, DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Sends the sample parent email to the signed-in staff member',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const template = await zite.emailTemplates.findOne({ filters: { templateName: 'Family confirmation' } });
    const subject = (template?.subject ?? DEFAULT_EMAIL_SUBJECT).replaceAll('[Parent First Name]', 'Maria').replaceAll('[Parent Name]', 'Maria Lopez');
    const body = (template?.body ?? DEFAULT_EMAIL_BODY).replaceAll('[Parent First Name]', 'Maria').replaceAll('[Parent Name]', 'Maria Lopez').replaceAll('[Support Email]', 'support@truelearners.org').replaceAll('[Learner List]', '**Avery Lopez** — Grade 4 · Intro to French\nMoodle account created\nUsername: avery@example.com\nTemporary password: [sample only]\nSet a new password after your first login.');
    await Email.send({ to: staff.email, subject: `[TEST] ${subject}`, logo: { url: 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png', width: 140, height: 100 }, body: [{ type: 'text', content: body }, { type: 'button', label: 'Go to the main website', href: 'https://truelearners.org', alignment: 'center' }, { type: 'text', content: 'Click Log in to access Moodle. Sample credentials are for preview only; do not use them to sign in.' }] });
    return { success: true };
  },
});
