import { zite } from 'zitejs/db';

export const ids = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
export const normalize = (value?: string) => (value ?? '').trim().toLowerCase();
export async function tokenHash(token: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function requireFamily(emailOrToken: string | undefined, sessionToken: string | undefined) {
  let email = normalize(emailOrToken);
  if (sessionToken) {
    const hash = await tokenHash(sessionToken);
    const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: hash } });
    if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new Error('Your portal sign-in expired. Please sign in again.');
    email = normalize(session.familyEmail);
  }
  if (!email) throw new Error('Please sign in to the parent portal.');
  const [enrollmentsResult, learnersResult] = await Promise.all([
    zite.enrollments.findAll({ limit: 2000 }),
    zite.learners.findAll({ limit: 2000 }),
  ]);
  let enrollments = enrollmentsResult.records.filter(row => row.status !== 'Cancelled' && normalize(row.familyEmail) === email);
  if (!enrollments.length) {
    const ownedLearnerIds = new Set(learnersResult.records.filter(row => normalize(row.learnerEmail) === email).map(row => row.id));
    const enrollmentIds = new Set(learnersResult.records.filter(row => ownedLearnerIds.has(row.id)).flatMap(row => ids(row.enrollment)));
    enrollments = enrollmentsResult.records.filter(row => row.status !== 'Cancelled' && enrollmentIds.has(row.id));
    email = normalize(enrollments[0]?.familyEmail) || email;
  }
  if (!enrollments.length) throw new Error('No active TrueLearners enrollment was found for this sign-in. Contact admin@truelearners.org if you think this is a mistake.');
  const enrollmentIds = new Set(enrollments.map(row => row.id));
  const learners = learnersResult.records.filter(row => ids(row.enrollment).some(id => enrollmentIds.has(id)) || enrollments.some(row => ids(row.learners).includes(row.id)));
  if (!learners.length) throw new Error('No students are currently linked to this family enrollment. Please contact admin@truelearners.org.');
  return { familyEmail: email, enrollments, learners, guardianName: enrollments[0].guardianName ?? '' };
}

export async function requirePortalIdentity(user: { id: string; email: string } | null | undefined, sessionToken?: string) {
  return requireFamily(user?.email, sessionToken);
}
