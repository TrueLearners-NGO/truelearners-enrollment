import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { BOOTSTRAP_ADMIN_EMAIL } from '../lib/entraConfig';
import { ids, requireAdmin, withEntraToken } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Lists TrueLearners staff roles and course assignments',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ users: z.array(z.object({ id: z.string(), email: z.string(), role: z.string(), accessStatus: z.string(), courseIds: z.array(z.string()), isBootstrap: z.boolean() })), courses: z.array(z.object({ id: z.string(), courseName: z.string() })) }),
  execute: async ({ input }) => {
    await requireAdmin(input.entraToken);
    const [staffRows, coursesResult] = await Promise.all([
      zite.staffAccess.findAll({ sort: [{ field: 'email', direction: 'asc' }], limit: 2000 }),
      zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
    ]);
    const users = staffRows.records.map(row => ({ id: row.id, email: row.email ?? '', role: row.role ?? 'Teacher', accessStatus: row.accessStatus ?? 'Revoked', courseIds: ids(row.courseAssignments), isBootstrap: row.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL }));
    if (!users.some(row => row.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL)) users.unshift({ id: 'bootstrap-admin', email: BOOTSTRAP_ADMIN_EMAIL, role: 'Admin', accessStatus: 'Active', courseIds: [], isBootstrap: true });
    return { users, courses: coursesResult.records.map(course => ({ id: course.id, courseName: course.courseName ?? 'Course' })) };
  },
});
