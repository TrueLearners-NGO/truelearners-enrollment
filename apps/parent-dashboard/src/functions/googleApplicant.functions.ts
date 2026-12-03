import { z } from 'zod/v3';
import { signedInFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';

export const createGoogleApplicantSession = signedInFn({ method: 'POST', description: 'Creates a secure applicant session for a signed-in Google account' })
  .validator(z.object({}))
  .handler(async ({ context }) => {
    const email = context.user.email?.trim().toLowerCase();
    if (!email) throw new ZiteError('UNAUTHORIZED', 'Google did not provide an email address for this account.');
    const { records } = await zite.applicants.findAll({ limit: 2000 });
    let applicant = records.find(row => row.email?.trim().toLowerCase() === email);
    const fullName = context.user.name?.trim() || email;
    const profileImageUrl = applicant?.profileImageUrl || context.user.image || null;
    if (applicant) await zite.applicants.update({ id: applicant.id, record: { email, fullName, profileImageUrl } });
    else applicant = await zite.applicants.create({ record: { email, fullName, phone: null, profileImageUrl } });

    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionToken));
    const tokenHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    await zite.applicantSessions.create({ record: { sessionLabel: `Google · ${email}`, tokenHash, applicant: applicant.id, expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken, name: fullName, email, profileImageUrl: context.user.image ?? '', provider: 'google' as const };
  });
