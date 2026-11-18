import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireFamily } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';

const inputSchema = z.object({ username: z.string().trim().min(1).max(254), password: z.string().min(1).max(500) });
const MOODLE = 'https://truelearners.org';
export default createEndpoint({
  description: 'Checks a Moodle login and starts a parent portal session for an enrolled family',
  inputSchema,
  outputSchema: z.object({ sessionToken: z.string(), familyEmail: z.string(), guardianName: z.string() }),
  execute: async ({ input }) => {
    const data = inputSchema.parse(input);
    let response: Response;
    try {
      response = await fetch(`${MOODLE}/login/token.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: data.username, password: data.password, service: 'moodle_mobile_app' }) });
    } catch (error) {
      await reportIssue({ title: 'Moodle login service is unreachable', source: 'Moodle error', details: error instanceof Error ? error.message : 'Network error during Moodle authentication.' });
      throw new Error('Moodle could not be reached right now. Please try another sign-in method or try again later.');
    }
    if (!response.ok) {
      await reportIssue({ title: 'Moodle login service returned an error', source: 'Moodle error', details: `HTTP ${response.status} while checking a parent login.` });
      throw new Error('Moodle could not check your login right now. Please try again later.');
    }
    const result = await response.json() as { token?: string; error?: string; errorcode?: string; message?: string };
    if (!result.token) throw new Error(result.message || 'Moodle did not accept that username and password. Check them and try again.');
    const serviceToken = process.env.ZITE_MOODLE_REST_TOKEN;
    const lookup = await fetch(`${MOODLE}/webservice/rest/server.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ wstoken: serviceToken, wsfunction: 'core_user_get_users_by_field', moodlewsrestformat: 'json', field: 'username', 'values[0]': data.username }) });
    if (!lookup.ok) {
      await reportIssue({ title: 'Moodle account lookup failed after login', source: 'Moodle error', details: `HTTP ${lookup.status} while finding the verified Moodle account.` });
      throw new Error('Moodle accepted the login but could not verify the account email. Please contact admin@truelearners.org.');
    }
    const users = await lookup.json() as Array<{ username?: string; email?: string }>;
    const user = users.find(row => row.username?.toLowerCase() === data.username.toLowerCase()) ?? users.find(row => row.email?.toLowerCase() === data.username.toLowerCase());
    const email = user?.email?.trim().toLowerCase();
    if (!email) throw new Error('We could not find an email address on that Moodle account. Please contact admin@truelearners.org.');
    const family = await requireFamily(email, undefined);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const sessionToken = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionToken));
    const tokenHash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
    await zite.parentPortalSessions.create({ record: { sessionLabel: `Moodle · ${email}`, tokenHash, moodleUsername: data.username, familyEmail: family.familyEmail, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(), revoked: false } });
    return { sessionToken, familyEmail: family.familyEmail, guardianName: family.guardianName };
  },
});
