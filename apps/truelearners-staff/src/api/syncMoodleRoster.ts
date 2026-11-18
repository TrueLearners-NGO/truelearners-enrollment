import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite, type LearnersRecordInput } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';
import { reportSystemIssue } from '../lib/issueReporter';

const MOODLE_URL = 'https://truelearners.org';
type MoodleRole = { roleid?: number; name?: string; shortname?: string };
type MoodleUser = { id: number; username?: string; firstname?: string; lastname?: string; email?: string; roles?: MoodleRole[]; suspended?: boolean };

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
function isStudent(user: MoodleUser) {
  if (!user.roles?.length) return true;
  return user.roles.some(role => Number(role.roleid) === 5 || /student|learner/i.test(`${role.shortname ?? ''} ${role.name ?? ''}`));
}
function chunks<T>(items: T[], size: number) { const result: T[][] = []; for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size)); return result; }

export default createEndpoint({
  description: 'Imports current Moodle course rosters into SIS learner records',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ courses: z.number(), rosterEntries: z.number(), added: z.number(), updated: z.number(), noLongerEnrolled: z.number() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    if (!staff.isAdmin) throw new Error('Only admin@truelearners.org can sync the Moodle roster.');
    const token = process.env.ZITE_MOODLE_REST_TOKEN;
    if (!token) throw new Error('Moodle is not configured. Add the shared Moodle token in Zite Secrets first.');
    const { records: allCourses } = await zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 });
    const courses = allCourses.filter(course => Number.isInteger(Number(course.moodleCourseId)) && Number(course.moodleCourseId) > 0);
    if (!courses.length) throw new Error('No Moodle course IDs are configured in SIS. Add the numeric Moodle course IDs to your courses first.');
    const seenIds = new Set<number>();
    for (const course of courses) {
      const id = Number(course.moodleCourseId);
      if (seenIds.has(id)) throw new Error(`Moodle course ID ${id} is assigned to more than one SIS course.`);
      seenIds.add(id);
    }
    const courseRosters = await Promise.all(courses.map(async course => {
      try {
        const result = await moodleCall(token, 'core_enrol_get_enrolled_users', { courseid: String(course.moodleCourseId) });
        if (!Array.isArray(result)) throw new Error(`Moodle returned an invalid roster for ${course.courseName ?? 'a course'}.`);
        return { course, users: result.filter(user => user.id > 0 && !user.suspended && isStudent(user)) };
      } catch (error) {
        await reportSystemIssue('Moodle roster synchronization failed', 'Moodle error', `${course.courseName ?? 'Course'}: ${error instanceof Error ? error.message : 'Moodle roster request failed.'}`);
        throw error;
      }
    }));
    const roster = new Map<string, { user: MoodleUser; course: (typeof courses)[number]; email: string; key: string }>();
    for (const { course, users } of courseRosters) for (const user of users) {
      const email = user.email?.trim().toLowerCase() ?? '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      const key = `${user.id}:${Number(course.moodleCourseId)}`;
      roster.set(key, { user, course, email, key });
    }
    const entries = [...roster.values()];
    const emailList = [...new Set(entries.map(entry => entry.email))];
    const courseIdList = courses.map(course => Number(course.moodleCourseId));
    const existingRows = emailList.length ? await zite.sql({
      query: 'SELECT l.id, LOWER(l."learnerEmail") AS email, c."moodleCourseId" AS "moodleCourseId", l."moodleUserId" AS "moodleUserId", l."moodleRosterKey" AS "moodleRosterKey", el."enrollmentsId" AS "enrollmentId" FROM "Learners" l LEFT JOIN "CoursesLearners" cl ON cl."learnersId" = l.id LEFT JOIN "Courses" c ON c.id = cl."coursesId" LEFT JOIN "EnrollmentsLearners" el ON el."learnersId" = l.id WHERE l."moodleRosterKey" = ANY($1::text[]) OR (LOWER(l."learnerEmail") = ANY($2::text[]) AND c."moodleCourseId" = ANY($3::numeric[]))',
      params: [entries.map(entry => entry.key), emailList, courseIdList],
    }) : { rows: [] };
    type Existing = { id: string; email: string; moodleCourseId: number; moodleUserId?: number; moodleRosterKey?: string; enrollmentId?: string };
    const existing = existingRows.rows as Existing[];
    const existingByKey = new Map(existing.filter(row => row.moodleRosterKey).map(row => [row.moodleRosterKey!, row]));
    const existingByEmailCourse = new Map(existing.map(row => [`${row.email}:${Number(row.moodleCourseId)}`, row]));
    const matchEntry = (entry: (typeof entries)[number]) => {
      const byKey = existingByKey.get(entry.key);
      if (byKey) return byKey;
      const byEmailCourse = existingByEmailCourse.get(`${entry.email}:${Number(entry.course.moodleCourseId)}`);
      return byEmailCourse && (!byEmailCourse.moodleUserId || Number(byEmailCourse.moodleUserId) === entry.user.id) ? byEmailCourse : undefined;
    };
    const enrollmentByEmail = new Map<string, string>();
    for (const row of existing) if (row.enrollmentId && !enrollmentByEmail.has(row.email)) enrollmentByEmail.set(row.email, row.enrollmentId);
    const users = new Map<number, { user: MoodleUser; email: string; enrollmentId?: string }>();
    for (const entry of entries) {
      const userState = users.get(entry.user.id) ?? { user: entry.user, email: entry.email, enrollmentId: enrollmentByEmail.get(entry.email) };
      users.set(entry.user.id, userState);
      const matched = matchEntry(entry);
      if (matched?.enrollmentId && !userState.enrollmentId) userState.enrollmentId = matched.enrollmentId;
    }
    const needsEnrollment = [...users.entries()].filter(([, value]) => !value.enrollmentId);
    for (const batch of chunks(needsEnrollment, 100)) {
      const result = await zite.enrollments.bulkCreate({ matchOn: ['submissionId'], records: batch.map(([userId, value]) => ({
        guardianName: `Moodle import — ${[value.user.firstname, value.user.lastname].filter(Boolean).join(' ') || value.email}`,
        familyEmail: null, phone: null, emergencyContactName: null, emergencyContactPhone: null, agreementSigned: false,
        submissionId: `moodle-import:${userId}`, status: 'Enrolled', source: 'Moodle sync', confirmationEmailSent: false,
        familyAccount: null, staffNotes: 'Imported from the Moodle course roster. Guardian contact details, grade, and agreement status were not supplied by Moodle.',
      })) });
      for (const enrollment of result.records) {
        const userId = Number((enrollment.submissionId ?? '').replace('moodle-import:', ''));
        const user = users.get(userId);
        if (user) user.enrollmentId = enrollment.id;
      }
    }
    let added = 0;
    let updated = 0;
    const toCreate: LearnersRecordInput[] = [];
    const currentKeys = new Set(entries.map(entry => entry.key));
    for (const entry of entries) {
      const matched = matchEntry(entry);
      const user = users.get(entry.user.id)!;
      const record = {
        learnerName: [entry.user.firstname, entry.user.lastname].filter(Boolean).join(' ') || entry.email,
        firstName: entry.user.firstname?.trim() || null, lastName: entry.user.lastname?.trim() || null,
        learnerEmail: entry.email, moodleUserId: entry.user.id, moodleRosterKey: entry.key,
        course: entry.course.id, eligibilityResult: 'Imported from Moodle roster', inLms: true,
        enrollment: user.enrollmentId ?? null,
      };
      if (matched) {
        await zite.learners.update({ id: matched.id, record });
        updated++;
      } else {
        toCreate.push({ ...record, grade: null, dateOfBirth: null, gender: null, age: null, enrollmentCode: null, attendance: null, studentFiles: null, parentMessages: null, systemIssues: null, parentAccount: null, agreementSignedAt: null, agreementOneDriveLink: null, agreementSyncedAt: null });
        added++;
      }
    }
    for (const batch of chunks(toCreate, 100)) await zite.learners.bulkCreate({ records: batch, matchOn: ['moodleRosterKey'] });
    const inactive = await zite.sql({ query: 'SELECT id FROM "Learners" WHERE "moodleRosterKey" IS NOT NULL AND NOT ("moodleRosterKey" = ANY($1::text[]))', params: [[...currentKeys]] });
    const inactiveIds = inactive.rows.map(row => String(row.id));
    for (const batch of chunks(inactiveIds, 50)) await Promise.all(batch.map(id => zite.learners.update({ id, record: { inLms: false } })));
    await zite.auditLogs.create({ record: { action: 'Moodle roster synchronized', category: 'Student', entityType: 'Moodle roster', entityId: null, details: `${entries.length} current roster entries across ${courses.length} courses; ${added} added, ${updated} updated, ${inactiveIds.length} marked no longer enrolled`, actor: null, actorEmail: staff.email } });
    return { courses: courses.length, rosterEntries: entries.length, added, updated, noLongerEnrolled: inactiveIds.length };
  },
});
