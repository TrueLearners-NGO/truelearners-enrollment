import { zite } from 'zitejs/db';

export const ids = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
export const normalize = (value?: string) => (value ?? '').trim().toLowerCase();

export async function tokenHash(token: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function syncExistingMoodleAccount(emailInput: string) {
  const email = normalize(emailInput);
  const serviceToken = process.env.ZITE_MOODLE_REST_TOKEN;
  if (!email || !serviceToken) return false;
  const response = await fetch('https://truelearners.org/webservice/rest/server.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ wstoken: serviceToken, wsfunction: 'core_user_get_users_by_field', moodlewsrestformat: 'json', field: 'email', 'values[0]': email }),
  });
  if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status} during account matching.`);
  const result = await response.json() as { id?: number; email?: string }[] | { exception?: string; message?: string };
  if (!Array.isArray(result)) {
    if (result.exception) throw new Error(result.message || 'Moodle rejected account matching.');
    return false;
  }
  const moodleUser = result.find(user => normalize(user.email) === email && Number.isInteger(user.id));
  if (!moodleUser?.id) return false;
  const { records } = await zite.learners.findAll({ limit: 2000 });
  const matching = records.filter(row => normalize(row.learnerEmail) === email && Number(row.moodleUserId ?? 0) !== moodleUser.id);
  await Promise.all(matching.map(row => zite.learners.update({ id: row.id, record: { moodleUserId: moodleUser.id, inLms: true } })));
  return true;
}

export async function requireFamily(emailOrToken?: string, sessionToken?: string, accountId?: string) {
  let email = normalize(emailOrToken);
  if (sessionToken) {
    const session = await zite.parentPortalSessions.findOne({ filters: { tokenHash: await tokenHash(sessionToken) } });
    if (!session || session.revoked || !session.expiresAt || Date.parse(session.expiresAt) <= Date.now()) throw new Error('Your portal sign-in expired. Please sign in again.');
    email = normalize(session.familyEmail);
    accountId = undefined;
  }
  if (!email && !accountId) throw new Error('Please sign in to the family portal.');

  const [enrollmentResult, learnerResult] = await Promise.all([
    zite.enrollments.findAll({ limit: 2000 }),
    zite.learners.findAll({ limit: 2000 }),
  ]);
  const directlyLinkedLearners = accountId ? learnerResult.records.filter(row => ids(row.parentAccount).includes(accountId)) : [];
  const emailLinkedLearners = learnerResult.records.filter(row => normalize(row.learnerEmail) === email);
  const candidateLearners = [...new Map([...directlyLinkedLearners, ...emailLinkedLearners].map(row => [row.id, row])).values()];
  const candidateIds = new Set(candidateLearners.map(row => row.id));
  const linkedEnrollmentIds = new Set(candidateLearners.flatMap(row => ids(row.enrollment)));
  const enrollments = enrollmentResult.records.filter(row => row.status !== 'Cancelled' && (
    (accountId && ids(row.familyAccount).includes(accountId)) || normalize(row.familyEmail) === email ||
    linkedEnrollmentIds.has(row.id) || ids(row.learners).some(id => candidateIds.has(id))
  ));
  if (!enrollments.length) throw new Error('No active TrueLearners family record is linked to this sign-in. Start registration or contact support@truelearners.org.');

  const enrollmentIds = new Set(enrollments.map(row => row.id));
  const learners = learnerResult.records.filter(row => {
    const linkedParents = ids(row.parentAccount);
    const linkedToFamilyEnrollment = ids(row.enrollment).some(id => enrollmentIds.has(id)) || enrollments.some(enrollment => ids(enrollment.learners).includes(row.id));
    return Boolean((accountId && linkedParents.includes(accountId)) || linkedToFamilyEnrollment || candidateIds.has(row.id));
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
