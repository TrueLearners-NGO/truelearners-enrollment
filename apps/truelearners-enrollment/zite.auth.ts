import { ziteAuth } from 'zitejs/auth/server';
import { zite } from 'zitejs/db';

async function isRevoked(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return true;
  const { records } = await zite.enrollmentAccess.findAll({ limit: 2000 });
  return records.some(row => row.accessStatus === 'Revoked' && row.familyEmail?.trim().toLowerCase() === normalized);
}

export default ziteAuth({
  hooks: {
    async beforeSignUp({ email }) {
      return await isRevoked(email)
        ? { deny: true, reason: 'This family email has been blocked by TrueLearners staff. Please contact support@truelearners.org.' }
        : { allow: true };
    },
    async beforeSignIn({ email }) {
      return await isRevoked(email)
        ? { deny: true, reason: 'This family email has been blocked by TrueLearners staff. Please contact support@truelearners.org.' }
        : { allow: true };
    },
    async verifySession({ user }) {
      return await isRevoked(user.email)
        ? { active: false }
        : { active: true, user: {} };
    },
  },
});
