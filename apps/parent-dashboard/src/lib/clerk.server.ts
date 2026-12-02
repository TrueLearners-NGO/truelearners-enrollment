import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';

export const applicantIds = (value?: string | string[] | null) => Array.isArray(value) ? value : value ? [value] : [];
export async function getApplicantSession(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const session = await zite.applicantSessions.findOne({ filters: { tokenHash } });
  if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new ZiteError('UNAUTHORIZED', 'Please sign in with your TrueLearners account to continue.');
  const applicantId = applicantIds(session.applicant)[0];
  const applicant = applicantId ? await zite.applicants.findOne({ id: applicantId }) : null;
  if (!applicant) throw new ZiteError('UNAUTHORIZED', 'This applicant session is no longer active. Please sign in again.');
  return applicant;
}
