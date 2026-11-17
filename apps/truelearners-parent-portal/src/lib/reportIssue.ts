import { integrations } from 'zitejs/integrations';
import { zite } from 'zitejs/db';

type IssueInput = { title: string; source: 'Moodle error' | 'OneDrive sync' | 'Parent portal'; app?: 'Parent Portal'; details: string; learnerId?: string };
async function jiraRequest<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  const { accessToken, cloudId } = await integrations.get('jira');
  const response = await fetch(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/2${path}`, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Jira request failed (${response.status}): ${text.slice(0, 250)}`);
  return (text ? JSON.parse(text) : {}) as T;
}
async function destinationProject() {
  try { await jiraRequest('/project/TLS'); return 'TLS'; } catch { /* Try to create the dedicated project. */ }
  try {
    const me = await jiraRequest<{ accountId: string }>('/myself');
    await jiraRequest('/project', 'POST', { key: 'TLS', name: 'TrueLearners System Issues', projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic', leadAccountId: me.accountId });
    return 'TLS';
  } catch { return 'TIC'; }
}
export async function reportIssue(input: IssueInput) {
  try {
    const compact = input.details.trim().slice(0, 3000);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${input.source}:${input.title}:${compact.slice(0, 180)}`));
    const fingerprint = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
    const existing = await zite.systemIssues.findOne({ filters: { fingerprint } });
    if (existing?.status === 'Open') {
      await zite.systemIssues.update({ id: existing.id, record: { occurrences: Number(existing.occurrences ?? 1) + 1, lastSeenAt: new Date().toISOString() } });
      if (existing.jiraIssueKey) await jiraRequest(`/issue/${existing.jiraIssueKey}/comment`, 'POST', { body: `This issue occurred again.\n\n${compact}` });
      return;
    }
    const projectKey = await destinationProject();
    const created = await jiraRequest<{ key: string }>('/issue', 'POST', { fields: { project: { key: projectKey }, issuetype: { name: 'Task' }, summary: input.title.slice(0, 250), description: compact } });
    const { siteUrl } = await integrations.get('jira');
    const link = siteUrl ? `${siteUrl}/browse/${created.key}` : null;
    await zite.systemIssues.create({ record: { title: input.title, source: input.source, app: input.app ?? 'Parent Portal', details: compact, fingerprint, learner: input.learnerId ?? null, occurrences: 1, jiraIssueKey: created.key, jiraLink: link, status: 'Open', lastSeenAt: new Date().toISOString() } });
  } catch (error) {
    console.error('Could not create or update the operational issue in Jira', error);
  }
}
