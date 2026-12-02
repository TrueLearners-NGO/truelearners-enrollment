import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';

export const getCourses = publicFn({
  method: 'GET',
  description: 'Shows the current family course options',
})
  .validator(z.object({}))
  .handler(async () => {
    const { records } = await zite.courses.findAll({ sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 });
    return { courses: records.filter(c => c.availability !== 'Hidden' || c.courseName?.trim().toLowerCase() === 'french 2').map(c => { const name = c.courseName ?? ''; const normalizedName = name.trim().toLowerCase(); const french2 = normalizedName === 'french 2'; const protectedCourse = normalizedName === 'intro to french' || normalizedName === 'french 1'; const minimumGrade = normalizedName === 'intro to french' ? 3 : normalizedName === 'french 1' ? 6 : normalizedName === 'french 2' ? 7 : Number(c.minimumGrade ?? 0); return { id: c.id, courseName: name, minimumGrade, enrollmentKey: '', availability: french2 ? 'On demand' : protectedCourse ? 'Open' : c.availability ?? 'Hidden', unavailableMessage: french2 ? 'French 2 is available on demand. Please contact us at support@truelearners.org for more information.' : c.unavailableMessage ?? undefined, description: c.description ?? undefined }; }) };
  });

export type GetCoursesOutputType = Awaited<ReturnType<typeof getCourses>>;
