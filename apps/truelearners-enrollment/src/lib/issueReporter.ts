import { integrations } from 'zitejs/integrations';
import { zite } from 'zitejs/db';
export async function reportIssue(title: string, source: 'Moodle fallback' | 'Moodle error' | 'Email failure' | 'OneDrive sync', details: string, learnerId?: string) {
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${source}:${title}:${details.slice(0, 180)}`));
    const fingerprint = [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join('');
    const previous = await zite.systemIssues.findOne({ filters: { fingerprint } });
    const { accessToken, cloudId, siteUrl } = await integrations.get('jira');
    const jira = async (path: string, method = 'GET', body?: unknown) => {
      const response = await fetch(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/2${path}`, { method, headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await response.text(); if (!response.ok) throw new Error(text.slice(0, 200)); return text ? JSON.parse(text) as any : {};
    };
    if (previous?.status === 'Open') {
      await zite.systemIssues.update({ id: previous.id, record: { occurrences: Number(previous.occurrences ?? 1) + 1, lastSeenAt: new Date().toISOString() } });
      if (previous.jiraIssueKey) await jira(`/issue/${previous.jiraIssueKey}/comment`, 'POST', { body: `Occurred again: ${details.slice(0, 2500)}` });
      return;
    }
    let project = 'TIC';
    try { await jira('/project/TLS'); project = 'TLS'; } catch {
      try { const me = await jira('/myself'); await jira('/project', 'POST', { key: 'TLS', name: 'TrueLearners System Issues', projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic', leadAccountId: me.accountId }); project = 'TLS'; } catch { /* Use the existing Tickets project. */ }
    }
    const issue = await jira('/issue', 'POST', { fields: { project: { key: project }, issuetype: { name: 'Task' }, summary: title.slice(0, 250), description: details.slice(0, 3000) } });
    await zite.systemIssues.create({ record: { title, source, app: 'Enrollment', details: details.slice(0, 3000), fingerprint, learner: learnerId ?? null, occurrences: 1, jiraIssueKey: issue.key, jiraLink: siteUrl ? `${siteUrl}/browse/${issue.key}` : null, status: 'Open', lastSeenAt: new Date().toISOString() } });
  } catch (error) { console.error('Could not record the enrollment operational issue in Jira', error); }
}
