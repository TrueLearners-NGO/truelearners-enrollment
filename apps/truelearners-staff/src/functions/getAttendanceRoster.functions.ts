import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff, ids , withEntraToken} from '../lib/staffAccess';

export const getAttendanceRoster = publicFn({
  method: 'POST',
  description: 'Loads a course roster and saved attendance for a selected date',
})
  .validator(withEntraToken(z.object({ courseId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })))
  .handler(async ({ data: input }) => {
    const staff = await requireStaff(input.entraToken, true);
    const data = z.object({ courseId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(input);
    const course = await zite.courses.findOne({ id: data.courseId });
    if (!course) throw new Error('Course not found.');
    if (!staff.isAdmin && !staff.assignedCourseIds.includes(data.courseId)) throw new Error('You can only take attendance for courses assigned to you.');
    const [learners, enrollments, saved] = await Promise.all([
      zite.learners.findAll({ limit: 2000 }),
      zite.enrollments.findAll({ limit: 2000 }),
      zite.attendance.findAll({ filters: { classDate: data.date }, limit: 2000 }),
    ]);
    const activeEnrollmentIds = new Set(enrollments.records.filter(e => e.status !== 'Cancelled').map(e => e.id));
    const marks = new Map(saved.records.filter(a => ids(a.course).includes(data.courseId)).map(a => [ids(a.learner)[0], { status: a.status ?? '', note: a.note ?? '' }]));
    const roster = learners.records.filter(l => ids(l.course).includes(data.courseId) && ids(l.enrollment).some(id => activeEnrollmentIds.has(id))).map(l => ({ id: l.id, name: l.learnerName ?? `${l.firstName ?? ''} ${l.lastName ?? ''}`.trim(), grade: l.grade ?? '', status: marks.get(l.id)?.status ?? '', note: marks.get(l.id)?.note ?? '' }));
    return { roster, courseName: course.courseName ?? 'Course' };
  });
