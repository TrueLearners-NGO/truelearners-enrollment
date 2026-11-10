export type Course = { id: string; courseName: string; minimumGrade: number; enrollmentKey: string; availability: string; unavailableMessage?: string; description?: string };
export type GradeValue = string | number;

export function normalizeGrade(value: GradeValue): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 12) return value;
  const text = String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^(k|kinder|kindergarten)$/.test(text)) return 0;
  const match = text.match(/^(?:grade\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*grade)?$/);
  if (!match) return null;
  const grade = Number(match[1]);
  return grade >= 1 && grade <= 12 ? grade : null;
}

export function eligibleCourses(gradeValue: GradeValue, courses: Course[]) {
  const grade = normalizeGrade(gradeValue);
  if (grade === null) return [];
  return courses.filter(course => course.availability === 'Open' && grade >= course.minimumGrade);
}

export const gradeOptions = ['Kindergarten', ...Array.from({ length: 12 }, (_, i) => `Grade ${i + 1}`)];
export const french2Message = 'French 2 is available on demand. Please contact us at support@truelearners.org for more information.';
