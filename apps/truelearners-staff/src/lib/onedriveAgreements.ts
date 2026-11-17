import { integrations } from 'zitejs/integrations';
import type { LearnersRecordType } from 'zitejs/db';
const base = 'https://graph.microsoft.com/v1.0/me/drive';
async function graph(token: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (!response.ok) throw new Error(`OneDrive returned HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`);
  return response;
}
async function ensureFolder(token: string, parentId: string | null, name: string): Promise<string> {
  const listUrl = parentId ? `${base}/items/${parentId}/children` : `${base}/root/children`;
  const list = await graph(token, listUrl); const data = await list.json() as { value: Array<{ id: string; name: string; folder?: unknown }> };
  const found = data.value.find(item => item.name === name && item.folder);
  if (found) return found.id;
  const created = await graph(token, listUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) });
  return (await created.json() as { id: string }).id;
}
function safe(value: string) { return value.normalize('NFKD').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, ' '); }
export async function copyAgreementToOneDrive(learner: LearnersRecordType, courseName: string) {
  const agreement = (learner.studentFiles ?? []).find(file => /signed-agreement/i.test(file.filename || file.originalName || ''));
  if (!agreement) throw new Error('No signed agreement PDF is attached to this student.');
  const { accessToken } = await integrations.get('onedrive');
  const parent = await ensureFolder(accessToken, null, 'TrueLearners');
  const folder = await ensureFolder(accessToken, parent, 'Signed Agreements');
  const fileName = `${safe(learner.learnerName ?? 'Student')} - ${safe(courseName || 'Course')} - Agreement - ${learner.id.slice(0, 8)}.pdf`;
  const children = await graph(accessToken, `${base}/items/${folder}/children`);
  const list = await children.json() as { value: Array<{ name: string; webUrl: string }> };
  const prior = list.value.find(item => item.name === fileName);
  if (prior) return { url: prior.webUrl, fileName };
  const pdf = await fetch(agreement.url);
  if (!pdf.ok) throw new Error(`Could not download the saved agreement PDF (HTTP ${pdf.status}).`);
  const content = await pdf.arrayBuffer();
  const uploaded = await graph(accessToken, `${base}/items/${folder}:/${encodeURIComponent(fileName)}:/content`, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: content });
  const item = await uploaded.json() as { webUrl: string };
  return { url: item.webUrl, fileName };
}
