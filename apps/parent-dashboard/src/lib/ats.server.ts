import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';

export const ids = (value?: string | string[] | null) => Array.isArray(value) ? value : value ? [value] : [];

export async function requireHiringAdmin(accessToken: string) {
  const response = await fetch('https://graph.microsoft.com/oidc/userinfo', { headers: { authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new ZiteError('UNAUTHORIZED', 'Microsoft sign-in expired. Please sign in again.');
  const profile = await response.json() as { sub?: string; email?: string; preferred_username?: string; name?: string };
  const email = (profile.email ?? profile.preferred_username ?? '').trim().toLowerCase();
  if (!email) throw new ZiteError('UNAUTHORIZED', 'Microsoft did not provide an email for this account.');
  if (email !== 'admin@truelearners.org') {
    const { records } = await zite.hiringAdmins.findAll({ limit: 2000 });
    if (!records.some(row => row.accessStatus === 'Active' && row.email?.trim().toLowerCase() === email)) throw new ZiteError('FORBIDDEN', 'Hiring administrator access is required.');
  }
  return { email, name: profile.name ?? email, objectId: profile.sub ?? '' };
}

export function toPublicJob(job: {
  id: string; title?: string | null; jobType?: string | null; team?: string | null; location?: string | null;
  commitment?: string | null; summary?: string | null; description?: string | null; openings?: number | null; closesOn?: string | null;
}) {
  return {
    id: job.id, title: job.title ?? '', jobType: job.jobType ?? 'Volunteer', team: job.team ?? 'General',
    location: job.location ?? 'Remote', commitment: job.commitment ?? '', summary: job.summary ?? '',
    description: job.description ?? '', openings: Number(job.openings ?? 0), closesOn: job.closesOn ?? null,
  };
}
