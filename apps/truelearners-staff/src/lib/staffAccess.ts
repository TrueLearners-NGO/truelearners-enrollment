import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { z } from 'zod/v3';
import { zite } from 'zitejs/db';
import { BOOTSTRAP_ADMIN_EMAIL, ENTRA_CLIENT_ID, ENTRA_TENANT_ID } from './entraConfig';
import { OKTA_CLIENT_ID, OKTA_ISSUER } from './oktaConfig';

const issuer = `https://login.microsoftonline.com/${ENTRA_TENANT_ID}/v2.0`;
const entraJwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${ENTRA_TENANT_ID}/discovery/v2.0/keys`));
const oktaJwks = createRemoteJWKSet(new URL(`${OKTA_ISSUER}/oauth2/v1/keys`));
export const STAFF_APP_ID = 'jzg8fs2mcw';
export const ADMIN_EMAIL = BOOTSTRAP_ADMIN_EMAIL;
export type StaffRole = 'Admin' | 'Teacher';
export type StaffIdentity = { id: string; email: string; entraObjectId: string; name: string; role: StaffRole; isAdmin: boolean; assignedCourseIds: string[] };
export const ids = (value: string | string[] | undefined) => Array.isArray(value) ? value : value ? [value] : [];
export const withEntraToken = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) => schema.extend({ entraToken: z.string().min(1) });

function roleFromRow(role?: string): StaffRole {
  if (role !== 'Admin' && role !== 'Teacher') throw new Error('Your staff role is not configured. Ask an administrator to review your access.');
  return role;
}
async function requireOktaStaff(token: string, allowTeacher: boolean, untrustedIssuer: string): Promise<StaffIdentity> {
  if (!OKTA_CLIENT_ID) throw new Error('Okta sign-in is not fully configured yet. Add the Okta OIDC Client ID to the Staff Portal.');
  let payload;
  try {
    ({ payload } = await jwtVerify(token, oktaJwks, { audience: OKTA_CLIENT_ID, issuer: OKTA_ISSUER, algorithms: ['RS256'] }));
  } catch {
    throw new Error('Your Okta sign-in has expired or is invalid. Sign in again.');
  }
  if (untrustedIssuer !== OKTA_ISSUER || payload.email_verified !== true) throw new Error('Okta must provide a verified TrueLearners staff email.');
  const email = String(payload.email ?? '').trim().toLowerCase();
  const subject = String(payload.sub ?? '');
  if (!email || !subject) throw new Error('Okta did not provide a verified staff identity.');
  const rows = await zite.staffAccess.findAll({ limit: 2000 });
  const matches = rows.records.filter(row => row.email?.trim().toLowerCase() === email);
  if (matches.length > 1) throw new Error('Duplicate staff records exist for this email. Ask an administrator to resolve them.');
  const row = matches[0];
  if (!row || row.accessStatus !== 'Active') throw new Error('Your Okta account is not actively provisioned for the Staff Portal. Ask an administrator to check Okta provisioning.');
  const role = email === BOOTSTRAP_ADMIN_EMAIL ? 'Admin' : roleFromRow(row.role);
  if (role === 'Teacher' && !allowTeacher) throw new Error('This area is limited to administrators.');
  return { id: row.id, email, entraObjectId: subject, name: String(payload.name ?? email), role, isAdmin: role === 'Admin', assignedCourseIds: ids(row.courseAssignments) };
}

export async function requireStaff(token: string, allowTeacher = false): Promise<StaffIdentity> {
  if (!token) throw new Error('Sign in with your TrueLearners Microsoft or Okta account to continue.');
  let untrustedIssuer = '';
  try { untrustedIssuer = String(decodeJwt(token).iss ?? ''); } catch { throw new Error('Your sign-in token is malformed. Sign in again.'); }
  if (untrustedIssuer === OKTA_ISSUER) return requireOktaStaff(token, allowTeacher, untrustedIssuer);

  let payload;
  try {
    ({ payload } = await jwtVerify(token, entraJwks, { audience: ENTRA_CLIENT_ID, issuer, algorithms: ['RS256'] }));
  } catch {
    throw new Error('Your Microsoft sign-in has expired or is invalid. Sign in again.');
  }
  if (payload.tid !== ENTRA_TENANT_ID) throw new Error('Sign-in is restricted to the TrueLearners Microsoft tenant.');
  const email = String(payload.preferred_username ?? payload.email ?? '').trim().toLowerCase();
  const entraObjectId = String(payload.oid ?? '');
  if (!email || !entraObjectId) throw new Error('Microsoft did not provide a verified staff identity.');
  const name = String(payload.name ?? email);
  const records = await zite.staffAccess.findAll({ limit: 2000 });
  const row = records.records.find(item => item.entraObjectId === entraObjectId || item.email?.trim().toLowerCase() === email);
  if (email === BOOTSTRAP_ADMIN_EMAIL) {
    if (row?.entraObjectId && row.entraObjectId !== entraObjectId) throw new Error('This administrator email is linked to a different Microsoft identity. Contact Zite support before changing it.');
    let rowId = row?.id;
    if (!row) {
      const created = await zite.staffAccess.create({ record: { email, entraObjectId, role: 'Admin', accessStatus: 'Active', courseAssignments: [], addedByEmail: email } });
      rowId = created.id;
    } else if (!row.entraObjectId) await zite.staffAccess.update({ id: row.id, record: { entraObjectId } });
    return { id: rowId ?? 'bootstrap-admin', email, entraObjectId, name, role: 'Admin', isAdmin: true, assignedCourseIds: ids(row?.courseAssignments) };
  }
  if (!row) {
    const created = await zite.staffAccess.create({ record: { email, entraObjectId, role: 'Teacher', accessStatus: 'Active', courseAssignments: [], addedByEmail: email } });
    return { id: created.id, email, entraObjectId, name, role: 'Teacher', isAdmin: false, assignedCourseIds: [] };
  }
  if (row.accessStatus !== 'Active' || (row.entraObjectId && row.entraObjectId !== entraObjectId)) {
    throw new Error('Your TrueLearners staff access is inactive. Ask an administrator to review your access.');
  }
  const role = roleFromRow(row.role);
  if (role === 'Teacher' && !allowTeacher) throw new Error('This area is limited to administrators.');
  if (!row.entraObjectId) await zite.staffAccess.update({ id: row.id, record: { entraObjectId } });
  return { id: row.id, email, entraObjectId, name, role, isAdmin: role === 'Admin', assignedCourseIds: ids(row.courseAssignments) };
}

export async function requireAdmin(token: string) {
  const staff = await requireStaff(token);
  if (staff.role !== 'Admin') throw new Error('Only TrueLearners administrators can manage this area.');
  return staff;
}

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
