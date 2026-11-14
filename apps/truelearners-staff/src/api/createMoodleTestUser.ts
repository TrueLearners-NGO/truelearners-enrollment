import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

const MOODLE_URL = 'https://truelearners.org';
type MoodleUser = { id: number; username?: string; email?: string; firstname?: string; lastname?: string; roles?: Array<{ roleid?: number; shortname?: string; name?: string }> };
async function moodleCall(token: string, functionName: string, fields: Record<string, string>) {
  const body = new URLSearchParams({ wstoken: token, wsfunction: functionName, moodlewsrestformat: 'json', ...fields });
  const response = await fetch(`${MOODLE_URL}/webservice/rest/server.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error(`Moodle returned HTTP ${response.status}.`);
  const result = await response.json() as MoodleUser[] | { exception?: string; message?: string; errorcode?: string };
  if (!Array.isArray(result) && result && typeof result === 'object' && 'exception' in result) {
    if (result.errorcode === 'accessexception') throw new Error(`Moodle denied the ${functionName} web-service function. Enable it for the external service attached to this token and verify the service user has the required permissions.`);
    throw new Error(`Moodle rejected ${functionName}: ${result.message || result.errorcode || 'unknown Moodle error'}`);
  }
  return result;
}
function randomPassword() {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@%&'];
  const alphabet = groups.join('');
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const chars = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let index = 4; index < 20; index++) chars.push(alphabet[bytes[index] % alphabet.length]);
  return chars.join('');
}

export default createEndpoint({
  description: 'Creates a test Moodle learner and enrolls them in Intro to French',
  inputSchema: withEntraToken(z.object({ firstName: z.string().trim().min(1), lastName: z.string().trim().min(1), email: z.string().email() })),
  outputSchema: z.object({ username: z.string(), temporaryPassword: z.string().nullable(), created: z.boolean(), enrolled: z.boolean(), alreadyEnrolled: z.boolean(), courseName: z.string() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can create a Moodle test learner.');
    const token = process.env.ZITE_MOODLE_REST_TOKEN;
    if (!token) throw new Error('Moodle is not configured. Add the shared Moodle token in Zite Secrets first.');
    const email = input.email.trim().toLowerCase();
    const { records: courses } = await zite.courses.findAll({ limit: 100 });
    const matches = courses.filter(course => course.courseName?.trim().toLowerCase() === 'intro to french');
    if (matches.length !== 1 || !Number.isInteger(Number(matches[0].moodleCourseId)) || Number(matches[0].moodleCourseId) <= 0) throw new Error('Set exactly one numeric Moodle course ID for Intro to French in SIS first.');
    const course = matches[0];
    const found = await moodleCall(token, 'core_user_get_users_by_field', { field: 'email', 'values[0]': email });
    let user = Array.isArray(found) ? found.find(candidate => candidate.email?.toLowerCase() === email) : undefined;
    let temporaryPassword: string | null = null;
    let created = false;
    if (!user) {
      temporaryPassword = randomPassword();
      const response = await moodleCall(token, 'core_user_create_users', {
        'users[0][username]': email,
        'users[0][password]': temporaryPassword,
        'users[0][firstname]': input.firstName.trim(),
        'users[0][lastname]': input.lastName.trim(),
        'users[0][email]': email,
        'users[0][auth]': 'manual',
        'users[0][preferences][0][type]': 'auth_forcepasswordchange',
        'users[0][preferences][0][value]': '1',
      });
      user = Array.isArray(response) ? response[0] : undefined;
      if (!user?.id) throw new Error('Moodle did not return the new test learner account.');
      created = true;
    }
    const current = await moodleCall(token, 'core_enrol_get_enrolled_users', { courseid: String(course.moodleCourseId) });
    if (!Array.isArray(current)) throw new Error('Moodle returned an invalid Intro to French roster.');
    const alreadyEnrolled = current.some(candidate => candidate.id === user!.id);
    if (!alreadyEnrolled) await moodleCall(token, 'enrol_manual_enrol_users', { 'enrolments[0][roleid]': '5', 'enrolments[0][userid]': String(user.id), 'enrolments[0][courseid]': String(course.moodleCourseId) });
    await zite.auditLogs.create({ record: { action: 'Moodle test learner enrolled', category: 'Student', entityType: 'Moodle test user', entityId: String(user.id), details: `${email} · ${course.courseName} · ${created ? 'new account' : 'existing account'}`, actor: null, actorEmail: staff.email } });
    return { username: user.username || email, temporaryPassword, created, enrolled: true, alreadyEnrolled, courseName: course.courseName ?? 'Intro to French' };
  },
});
