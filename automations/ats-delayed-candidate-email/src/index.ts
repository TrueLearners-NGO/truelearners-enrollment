import { createAutomation } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { integrations } from 'zitejs/integrations';

export default createAutomation({
  description: 'Sends candidate emails when their recruiter-selected delay has elapsed',
  on: { type: 'database', table: 'scheduledCandidateEmails', events: ['created'], label: 'When a delayed candidate email is queued' },
  run: async ({ input, step }) => {
    const id = input.recordId;
    const queued = await zite.scheduledCandidateEmails.findOne({ filters: { id } });
    if (!queued || queued.state !== 'Pending' || !queued.sendAt || !queued.recipientEmail) return { skipped: 'email is missing or no longer pending' };
    const dueAt = new Date(queued.sendAt);
    if (dueAt.getTime() > Date.now()) await step.sleepUntil(`wait-${id}`, dueAt);
    const current = await zite.scheduledCandidateEmails.findOne({ filters: { id } });
    if (!current || current.state !== 'Pending' || !current.recipientEmail) return { skipped: 'email was cancelled before its send time' };
    await step.run(`send-${id}`, async () => {
      const { accessToken: apiKey } = await integrations.get('brevo');
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: 'TrueLearners', email: 'hello@engage.truelearners.org' },
          to: [{ email: current.recipientEmail }],
          subject: current.subject ?? 'Application update from TrueLearners',
          htmlContent: `<p style="margin:0;white-space:pre-wrap;">${(current.body ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>')}</p>`,
          textContent: current.body ?? '',
        }),
      });
      if (!response.ok) throw new Error(`Brevo rejected a delayed candidate email (${response.status}).`);
      return await response.json().catch(() => ({}));
    });
    await step.run(`mark-sent-${id}`, () => zite.scheduledCandidateEmails.update({ id, record: { state: 'Sent' } }));
    return { sent: true };
  },
});
