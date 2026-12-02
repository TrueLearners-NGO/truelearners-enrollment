import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { ids, requireStaff, withEntraToken } from '../lib/staffAccess';
const schema = withEntraToken(z.object({}));
export const getParentInbox = publicFn({
  method: 'POST',
  description: 'Loads parent conversations visible to the signed-in staff member',
})
  .validator(schema)
  .handler(async ({ data: input }): Promise<any> => {
  const staff = await requireStaff(input.entraToken, true);
  const [messages, replies, learners, courses, issues] = await Promise.all([zite.parentMessages.findAll({ sort: [{ field: 'lastActivityAt', direction: 'desc' }], limit: 2000 }), zite.messageReplies.findAll({ limit: 2000 }), zite.learners.findAll({ limit: 2000 }), zite.courses.findAll({ limit: 2000 }), staff.isAdmin ? zite.systemIssues.findAll({ sort: [{ field: 'lastSeenAt', direction: 'desc' }], limit: 100 }) : Promise.resolve({ records: [] })]);
  const allowed = messages.records.filter(row => staff.isAdmin || row.recipientEmail?.trim().toLowerCase() === staff.email);
  const learnerNames = new Map(learners.records.map(row => [row.id, row.learnerName ?? 'Student'])); const courseNames = new Map(courses.records.map(row => [row.id, row.courseName ?? 'Course']));
  return { conversations: allowed.map(row => ({ ...row, learnerName: ids(row.learner)[0] ? learnerNames.get(ids(row.learner)[0]) : 'Student', courseName: ids(row.course)[0] ? courseNames.get(ids(row.course)[0]) : 'Course' })), replies: replies.records.filter(reply => allowed.some(row => ids(reply.conversation).includes(row.id))), issues: issues.records };
});
