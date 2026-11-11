import { ziteAuth } from 'zitejs/auth/server';
import { zite } from 'zitejs/db';

async function isFamilyAllowed(email: string) {
  const normalized = email.trim().toLowerCase();
  const access = await zite.enrollmentAccess.findOne({ filters: { familyEmail: normalized } });
  if (access?.accessStatus === 'Revoked') return false;
  if (access?.accessStatus === 'Active') return true;
  const legacy = await zite.sql({
    query: 'SELECT id FROM "Enrollments" WHERE LOWER("familyEmail") = $1 LIMIT 1',
    params: [normalized],
  });
  return legacy.rows.length > 0;
}

export default ziteAuth({
  hooks: {
    async beforeSignUp({ email }) {
      return await isFamilyAllowed(email)
        ? { allow: true }
        : { deny: true, reason: 'Family sign-in is available only to families approved by TrueLearners staff.' };
    },
    async beforeSignIn({ email }) {
      return await isFamilyAllowed(email)
        ? { allow: true }
        : { deny: true, reason: 'This email is not approved for family sign-in. Contact support@truelearners.org.' };
    },
    async verifySession({ user }) {
      const allowed = await isFamilyAllowed(user.email);
      return allowed ? { active: true, user: {} } : { active: false };
    },
  },
});
