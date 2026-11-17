import { ziteAuth } from 'zitejs/auth/server';
import { zite } from 'zitejs/db';

async function isEnrolled(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const { records } = await zite.enrollments.findAll({ limit: 2000 });
  return records.some(row => row.status !== 'Cancelled' && row.familyEmail?.trim().toLowerCase() === normalized);
}

export default ziteAuth({
  hooks: {
    async beforeSignUp({ email }) {
      return await isEnrolled(email)
        ? { allow: true }
        : { deny: true, reason: 'Use the email address on your active TrueLearners enrollment.' };
    },
    async beforeSignIn({ email }) {
      return await isEnrolled(email)
        ? { allow: true }
        : { deny: true, reason: 'This email is not on an active TrueLearners enrollment.' };
    },
    async verifySession({ user }) {
      return await isEnrolled(user.email)
        ? { active: true }
        : { active: false };
    },
  },
});
