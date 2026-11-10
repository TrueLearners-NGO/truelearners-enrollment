import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Loads the staff dashboard and registration lists',
  inputSchema: z.object({}),
  outputSchema: z.object({ counts: z.object({ families: z.number(), learners: z.number(), inLms: z.number(), attendance: z.number() }), enrollments: z.array(z.any()), learners: z.array(z.any()), courses: z.array(z.any()) }),
  execute: async ({ context }) => {
    requireStaff(context);
    const counts = await zite.sql({ query: 'SELECT (SELECT COUNT(*) FROM "Enrollments") AS families, (SELECT COUNT(*) FROM "Learners") AS learners, (SELECT COUNT(*) FROM "Learners" WHERE "inLms" = true) AS "inLms", (SELECT COUNT(*) FROM "Attendance") AS attendance' });
    const [enrollments, learners, courses] = await Promise.all([
      zite.enrollments.findAll({ sort: [{ field: 'submittedAt', direction: 'desc' }], limit: 2000 }),
      zite.learners.findAll({ limit: 2000 }),
      zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
    ]);
    const row = counts.rows[0] ?? {};
    return { counts: { families: Number(row.families ?? 0), learners: Number(row.learners ?? 0), inLms: Number(row.inLms ?? 0), attendance: Number(row.attendance ?? 0) }, enrollments: enrollments.records, learners: learners.records, courses: courses.records };
  },
});
