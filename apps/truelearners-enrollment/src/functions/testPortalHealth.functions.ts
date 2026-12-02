import { z } from 'zod/v3';
import { signedInFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';
import { integrations } from 'zitejs/integrations';
import { requirePortalIdentity, ids } from '../lib/portalAccess';

const TEST_EMAIL = 'test@truelearners.org';
const outputSchema = z.object({
  checks: z.array(z.object({ key: z.string(), name: z.string(), status: z.enum(['passed', 'failed', 'skipped']), detail: z.string() })),
  completedAt: z.string(),
});

type Check = z.infer<typeof outputSchema>['checks'][number];
async function check(key: string, name: string, run: () => Promise<string>): Promise<Check> {
  try { return { key, name, status: 'passed', detail: await run() }; }
  catch (error) { return { key, name, status: 'failed', detail: error instanceof Error ? error.message : 'The check could not be completed.' }; }
}

export const testPortalHealth = signedInFn({
  method: 'POST',
  description: 'Runs safe portal, integration and test-email checks for the TrueLearners test account',
})
  .validator(z.object({}))
  .handler(async ({ context }) => {
    if (context.user.email.trim().toLowerCase() !== TEST_EMAIL) throw new ZiteError({ code: 'FORBIDDEN', message: 'Test suite access denied for this account.', userFacingMessage: 'The test suite is available only to the configured test account.' });

    const checks = await Promise.all([
      check('family', 'Family records & portal data', async () => {
        const family = await requirePortalIdentity(context.user);
        const learnerIds = family.learners.map(row => row.id);
        const courseIds = [...new Set(family.learners.flatMap(row => ids(row.course)))];
        const [courses, attendance, announcements, conversations] = await Promise.all([
          zite.courses.findAll({ filters: { id: { in: courseIds } }, limit: 2000 }),
          zite.attendance.findAll({ filters: { learner: { in: learnerIds } }, limit: 2000 }),
          zite.sentMessages.findAll({ limit: 100 }),
          zite.parentMessages.findAll({ filters: { senderEmail: family.familyEmail }, limit: 100 }),
        ]);
        if (!learnerIds.length) throw new Error('The test account has no linked student records.');
        return `Family access verified; ${learnerIds.length} student(s), ${courses.records.length} course(s), ${attendance.records.length} attendance record(s), ${announcements.records.length} announcement(s), and ${conversations.records.length} conversation(s) are readable.`;
      }),
      check('moodle', 'Moodle service connection', async () => {
        const token = process.env.ZITE_MOODLE_REST_TOKEN;
        const response = await fetch('https://truelearners.org/webservice/rest/server.php', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ wstoken: token, wsfunction: 'core_webservice_get_site_info', moodlewsrestformat: 'json' }),
        });
        if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status}.`);
        const result = await response.json() as { exception?: string; message?: string; sitename?: string };
        if (result.exception) throw new Error(result.message || 'Moodle rejected the service check.');
        return `Moodle responded${result.sitename ? ` (${result.sitename})` : ''}; this was a read-only check.`;
      }),
      check('onedrive', 'OneDrive connection', async () => {
        const { accessToken } = await integrations.get('onedrive');
        const response = await fetch('https://graph.microsoft.com/v1.0/me/drive?$select=id,name,driveType', { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!response.ok) throw new Error(`OneDrive returned HTTP ${response.status}.`);
        const drive = await response.json() as { name?: string };
        return `OneDrive drive is reachable${drive.name ? ` (${drive.name})` : ''}; no files were changed.`;
      }),
      check('jira', 'Jira issue tracking connection', async () => {
        const { accessToken, cloudId } = await integrations.get('jira');
        const response = await fetch(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/2/myself`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Jira returned HTTP ${response.status}.`);
        await response.json();
        return 'Jira authentication is working; no issues or projects were changed.';
      }),
      check('email', 'Test email delivery', async () => {
        const sentAt = new Date().toISOString();
        const result = await Email.send({
          to: TEST_EMAIL,
          fromName: 'No Reply: TrueLearners',
          subject: 'TrueLearners portal test email',
          idempotencyKey: `portal-test-${crypto.randomUUID()}`,
          body: [{ type: 'text', content: `This is a test delivery from the TrueLearners Family Portal.\n\nEmail service check: passed\nTest account: ${TEST_EMAIL}\nTime: ${sentAt}\n\nNo family or student records were changed by this email test.` }],
          layout: 'plain',
        });
        if (!result.success) throw new Error(result.warnings?.join('; ') || 'The email service did not confirm delivery.');
        return `Test email sent only to ${TEST_EMAIL}. Check that inbox to confirm arrival.`;
      }),
    ]);

    checks.push({ key: 'writes', name: 'Enrollment, edits, attendance & file writes', status: 'skipped', detail: 'Not replayed: those actions change real student, attendance, agreement, Moodle, or file records. Use the portal’s normal forms with disposable test records to verify them.' });
    return { checks, completedAt: new Date().toISOString() };
  });

export type TestPortalHealthOutputType = Awaited<ReturnType<typeof testPortalHealth>>;
