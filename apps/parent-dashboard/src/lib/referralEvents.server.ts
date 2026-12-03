import { zite } from 'zitejs/db';
import { integrations } from 'zitejs/integrations';
import type { ReferralAttribution } from './referral';

export async function recordReferralEvent(app: 'Family Portal' | 'Opportunities ATS', eventType: 'Family Signup' | 'Applicant Signup' | 'ATS Application', attribution: ReferralAttribution) {
  const source = attribution.referralSource || 'Direct';
  const event = await zite.referralEvents.create({ record: {
    eventSummary: `${app} · ${eventType} · ${source}`.slice(0, 255), app, eventType,
    referralSource: source, referrerHost: attribution.referrerHost || null, landingPath: attribution.landingPath || null,
    utmSource: attribution.utmSource || null, utmMedium: attribution.utmMedium || null, utmCampaign: attribution.utmCampaign || null,
    jiraIssueKey: null, syncStatus: 'Pending',
  } });
  try {
    const { accessToken, cloudId } = await integrations.get('jira');
    const response = await fetch(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/2/issue`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        project: { key: 'FAMREF' }, issuetype: { name: 'Task' },
        summary: `${app}: ${eventType} from ${source}`.slice(0, 255),
        description: [
          `App: ${app}`, `Event: ${eventType}`, `Referral source: ${source}`,
          `Referrer host: ${attribution.referrerHost || 'Direct'}`, `Landing path: ${attribution.landingPath || '/'}`,
          attribution.utmSource ? `UTM source: ${attribution.utmSource}` : '',
          attribution.utmMedium ? `UTM medium: ${attribution.utmMedium}` : '',
          attribution.utmCampaign ? `UTM campaign: ${attribution.utmCampaign}` : '',
          `Recorded: ${new Date().toISOString()}`,
        ].filter(Boolean).join('\n'),
      } }),
    });
    if (!response.ok) {
      console.error('Referral event Jira sync failed', response.status);
      await zite.referralEvents.update({ id: event.id, record: { syncStatus: 'Failed' } });
      return;
    }
    const issue = await response.json() as { key?: string };
    await zite.referralEvents.update({ id: event.id, record: { jiraIssueKey: issue.key ?? null, syncStatus: issue.key ? 'Synced' : 'Failed' } });
  } catch (error) {
    console.error('Referral event Jira sync unavailable', error instanceof Error ? error.message : 'Unknown Jira error');
    await zite.referralEvents.update({ id: event.id, record: { syncStatus: 'Failed' } });
  }
}
