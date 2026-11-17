import { integrations } from 'zitejs/integrations';
import type { LearnersRecordType } from 'zitejs/db';
const base = 'https://graph.microsoft.com/v1.0/me/drive';
async function request(token: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error(`OneDrive returned HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return response;
}
async function folder(token: string, parentId: string | null, name: string) {
  const url = parentId ? `${base}/items/${parentId}/children` : `${base}/root/children`;
  const existing = await request(token, url); const rows = await existing.json() as { value: Array<{ id: string; name: string; folder?: unknown }> };
  const match = rows.value.find(item => item.name === name && item.folder); if (match) return match.id;
  const result = await request(token, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) });
  return (await result.json() as { id: string }).id;
}
const safe = (value: string) => value.normalize('NFKD').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, ' ');
export async function syncAgreement(learner: LearnersRecordType, courseName: string) {
  const file = (learner.studentFiles ?? []).find(item => /signed-agreement/i.test(item.filename || item.originalName || ''));
  if (!file) throw new Error('No signed agreement PDF found on the learner record.');
  const { accessToken } = await integrations.get('onedrive');
  const root = await folder(accessToken, null, 'TrueLearners'); const target = await folder(accessToken, root, 'Signed Agreements');
  const fileName = `${safe(learner.learnerName ?? 'Student')} - ${safe(courseName || 'Course')} - Agreement - ${learner.id.slice(0, 8)}.pdf`;
  const existing = await request(accessToken, `${base}/items/${target}/children`); const items = await existing.json() as { value: Array<{ name: string; webUrl: string }> };
  const match = items.value.find(item => item.name === fileName); if (match) return { url: match.webUrl };
  const pdf = await fetch(file.url); if (!pdf.ok) throw new Error(`Could not download signed agreement PDF (HTTP ${pdf.status}).`);
  const uploaded = await request(accessToken, `${base}/items/${target}:/${encodeURIComponent(fileName)}:/content`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: await pdf.arrayBuffer() });
  return { url: (await uploaded.json() as { webUrl: string }).webUrl };
}
