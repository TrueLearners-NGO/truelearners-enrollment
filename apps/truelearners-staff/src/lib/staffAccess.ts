export const STAFF_APP_ID = 'jzg8fs2mcw';
export const ADMIN_EMAIL = 'admin@truelearners.org';
export function requireStaff(context: { user?: { id?: string; email?: string } | null }) {
  const email = context.user?.email?.trim().toLowerCase() ?? '';
  if (!email.endsWith('@truelearners.org')) throw new Error('Only @truelearners.org staff can use this dashboard.');
  return { id: context.user?.id ?? '', email, isAdmin: email === ADMIN_EMAIL };
}
export function ids(value: string | string[] | undefined) { return Array.isArray(value) ? value : value ? [value] : []; }
export function gradeNumber(value: string) {
  const text = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (['k', 'kinder', 'kindergarten'].includes(text)) return 0;
  const match = text.match(/^(?:grade\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*grade)?$/);
  if (!match) return null;
  const number = Number(match[1]);
  return number >= 1 && number <= 12 ? number : null;
}
export const DEFAULT_EMAIL_SUBJECT = 'Your TrueLearners Moodle access, [Parent First Name]!';
export const DEFAULT_EMAIL_BODY = 'Hi [Parent First Name],\n\nThank you for registering with TrueLearners! Your registration is confirmed.\n\n[Learner List]\n\nFor each new Moodle account, use the temporary password above and set a new password immediately after the first login. If Moodle setup is unavailable, use the course enrollment key shown for that learner.\n\nFrench 2 is available on demand. Please contact us at support@truelearners.org for more information.\n\nQuestions? Email [Support Email].';
