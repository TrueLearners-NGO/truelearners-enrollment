import { zite } from 'zitejs/db';

export const ids = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
export const normalize = (value?: string) => (value ?? '').trim().toLowerCase();

export async function tokenHash(token: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function requireFamily(emailOrToken?: string, sessionToken?: string, accountId?: string) {
  let email = normalize(emailOrToken);
  if (sessionToken) {
    const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: await tokenHash(sessionToken) } });
    if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) {
      throw new Error('Your portal sign-in expired. Please sign in again.');
    }
    email = normalize(session.familyEmail);
    accountId = undefined;
  }
  if (!email && !accountId) throw new Error('Please sign in to the family portal.');

  const [enrollmentResult, learnerResult] = await Promise.all([
    zite.enrollments.findAll({ limit: 2000 }),
    zite.learners.findAll({ limit: 2000 }),
  ]);
  const directlyLinkedLearners = accountId ? learnerResult.records.filter(row => ids(row.parentAccount).includes(accountId)) : [];
  const directlyLinkedEnrollmentIds = new Set(directlyLinkedLearners.flatMap(row => ids(row.enrollment)));
  let enrollments = enrollmentResult.records.filter(row => row.status !== 'Cancelled' && (
    (accountId && ids(row.familyAccount).includes(accountId)) || normalize(row.familyEmail) === email || directlyLinkedEnrollmentIds.has(row.id)
  ));
  const matchingLearners = learnerResult.records.filter(row => normalize(row.learnerEmail) === email);
  if (!enrollments.length && !accountId && matchingLearners.length) {
    throw new Error('This portal is for parents and guardians. Students can open Moodle to access their courses.');
  }
  if (!enrollments.length) throw new Error('No active TrueLearners family record is linked to this sign-in. Start registration or contact support@truelearners.org.');

  const enrollmentIds = new Set(enrollments.map(row => row.id));
  const learners = learnerResult.records.filter(row => {
    const linkedParents = ids(row.parentAccount);
    const linkedToFamilyEnrollment = ids(row.enrollment).some(id => enrollmentIds.has(id)) || enrollments.some(enrollment => ids(enrollment.learners).includes(row.id));
    return Boolean((accountId && linkedParents.includes(accountId)) || linkedToFamilyEnrollment);
  });
  if (!learners.length) throw new Error('No students are currently linked to this family. Start registration or contact support@truelearners.org.');
  const familyEmail = email || normalize(enrollments[0]?.familyEmail);
  return { familyEmail, enrollments, learners, guardianName: enrollments[0].guardianName ?? '' };
}

export async function getPortalEmailFromSession(sessionToken: string) {
  const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: await tokenHash(sessionToken) } });
  if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new Error('Your portal sign-in expired. Please sign in again.');
  const email = normalize(session.familyEmail);
  if (!email) throw new Error('Please sign in to the family portal.');
  return email;
}

export async function requirePortalIdentity(user: { id: string; email: string } | null | undefined, sessionToken?: string) {
  return requireFamily(user?.email, sessionToken, user?.id);
}
