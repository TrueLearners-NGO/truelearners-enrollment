import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { BOOTSTRAP_ADMIN_EMAIL } from '../lib/entraConfig';
import { ids, requireAdmin, withEntraToken } from '../lib/staffAccess';

export const getStaffRoles = publicFn({
  method: 'POST',
  description: 'Lists TrueLearners staff roles and course assignments',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }) => {
    await requireAdmin(input.entraToken);
    const [staffRows, coursesResult] = await Promise.all([
      zite.staffAccess.findAll({ sort: [{ field: 'email', direction: 'asc' }], limit: 2000 }),
      zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
    ]);
    const users = staffRows.records.map(row => ({ id: row.id, email: row.email ?? '', role: row.role ?? 'Teacher', accessStatus: row.accessStatus ?? 'Revoked', courseIds: ids(row.courseAssignments), isBootstrap: row.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL }));
    if (!users.some(row => row.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL)) users.unshift({ id: 'bootstrap-admin', email: BOOTSTRAP_ADMIN_EMAIL, role: 'Admin', accessStatus: 'Active', courseIds: [], isBootstrap: true });
    return { users, courses: coursesResult.records.map(course => ({ id: course.id, courseName: course.courseName ?? 'Course' })) };
  });
