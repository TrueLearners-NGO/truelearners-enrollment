import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite, type CoursesRecordType, type EnrollmentsRecordType, type LearnersRecordType } from 'zitejs/db';
import { requireStaff, withEntraToken, type StaffIdentity } from '../lib/staffAccess';

type StaffData = {
  counts: { families: number; learners: number; inLms: number; attendance: number };
  enrollments: EnrollmentsRecordType[];
  learners: LearnersRecordType[];
  courses: CoursesRecordType[];
  parentAccounts: Array<{ id: string; email: string; name: string }>;
  access: Pick<StaffIdentity, 'email' | 'name' | 'role' | 'assignedCourseIds'>;
};
const emptyCounts = { families: 0, learners: 0, inLms: 0, attendance: 0 };
export default createEndpoint({
  description: 'Loads data allowed for the signed-in TrueLearners staff role',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({
    counts: z.object({ families: z.number(), learners: z.number(), inLms: z.number(), attendance: z.number() }),
    enrollments: z.array(z.any()), learners: z.array(z.any()), courses: z.array(z.any()), parentAccounts: z.array(z.any()),
    access: z.object({ email: z.string(), name: z.string(), role: z.enum(['Admin', 'Teacher']), assignedCourseIds: z.array(z.string()) }),
  }),
  execute: async ({ input }): Promise<StaffData> => {
    const staff = await requireStaff(input.entraToken, true);
    const courseResult = await zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 });
    const assignedCourses = courseResult.records.filter(course => staff.isAdmin || staff.assignedCourseIds.includes(course.id));
    const access = { email: staff.email, name: staff.name, role: staff.role, assignedCourseIds: staff.assignedCourseIds };
    if (!staff.isAdmin) return { counts: emptyCounts, enrollments: [], learners: [], courses: assignedCourses.map(course => ({ id: course.id, courseName: course.courseName ?? 'Course' })) as CoursesRecordType[], parentAccounts: [], access };
    const counts = await zite.sql({ query: 'SELECT (SELECT COUNT(*) FROM "Enrollments") AS families, (SELECT COUNT(*) FROM "Learners") AS learners, (SELECT COUNT(*) FROM "Learners" WHERE "inLms" = true) AS "inLms", (SELECT COUNT(*) FROM "Attendance") AS attendance' });
    const [enrollments, learners, users] = await Promise.all([
      zite.enrollments.findAll({ sort: [{ field: 'submittedAt', direction: 'desc' }], limit: 2000 }),
      zite.learners.findAll({ limit: 2000 }),
      zite.auth.findAllUsers({ appIds: ['tgrpnysk3g', 'p5fpga8xkj'], sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000 }),
    ]);
    const parentAccounts = users.records.map(user => ({ id: user.id, email: user.email, name: user.name || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email }));
    const row = counts.rows[0] ?? {};
    return { counts: { families: Number(row.families ?? 0), learners: Number(row.learners ?? 0), inLms: Number(row.inLms ?? 0), attendance: Number(row.attendance ?? 0) }, enrollments: enrollments.records, learners: learners.records, courses: assignedCourses, parentAccounts, access };
  },
});
