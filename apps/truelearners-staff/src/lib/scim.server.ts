import { zite, type StaffAccessRecordType } from 'zitejs/db';
import { BOOTSTRAP_ADMIN_EMAIL } from './entraConfig';
import { ids } from './staffAccess';

const USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
const LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
const ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
const baseUrl = () => `${process.env.ZITE_APP_URL}/api/scim/v2`;

type ScimUserInput = {
  userName?: unknown;
  userType?: unknown;
  role?: unknown;
  active?: unknown;
  displayName?: unknown;
  name?: { givenName?: unknown; familyName?: unknown; formatted?: unknown };
  emails?: Array<{ value?: unknown; primary?: unknown }>;
  externalId?: unknown;
};
type StaffRow = StaffAccessRecordType;

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Content-Type': 'application/scim+json; charset=utf-8' } });
}
function scimError(status: number, detail: string, scimType?: string) {
  return json({ schemas: [ERROR_SCHEMA], status: String(status), detail, ...(scimType ? { scimType } : {}) }, status);
}
function secretMatches(candidate: string, expected: string) {
  if (!candidate || candidate.length > 512) return false;
  const a = new TextEncoder().encode(candidate);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}
function authorized(request: Request) {
  const supplied = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
  return secretMatches(supplied, process.env.ZITE_OKTA_SCIM_BEARER_TOKEN);
}
function requireAuth(request: Request) {
  return authorized(request) ? null : new Response(JSON.stringify({ schemas: [ERROR_SCHEMA], status: '401', detail: 'A valid SCIM bearer token is required.' }), {
    status: 401,
    headers: { 'Content-Type': 'application/scim+json; charset=utf-8', 'WWW-Authenticate': 'Bearer' },
  });
}
function resource(row: StaffRow) {
  const email = row.email?.trim().toLowerCase() ?? '';
  const role = email === BOOTSTRAP_ADMIN_EMAIL ? 'Admin' : row.role === 'Admin' ? 'Admin' : 'Teacher';
  const active = row.accessStatus === 'Active';
  return {
    schemas: [USER_SCHEMA],
    id: row.id,
    userName: email,
    displayName: email.split('@')[0] ?? email,
    emails: email ? [{ value: email, type: 'work', primary: true }] : [],
    active,
    userType: role,
    meta: { resourceType: 'User', location: `${baseUrl()}/Users/${encodeURIComponent(row.id)}` },
  };
}
function normalizeEmail(input: ScimUserInput) {
  const email = typeof input.userName === 'string' ? input.userName : input.emails?.find(item => item.primary)?.value ?? input.emails?.[0]?.value;
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return null;
  return email.trim().toLowerCase();
}
function parseRole(value: unknown, email: string, fallback?: string) {
  if (email === BOOTSTRAP_ADMIN_EMAIL) return 'Admin';
  if (value === undefined || value === null || value === '') return fallback === 'Admin' || fallback === 'Teacher' ? fallback : null;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'admin' || normalized === 'administrator') return 'Admin';
  if (normalized === 'teacher') return 'Teacher';
  return null;
}
async function allStaffRows() {
  return (await zite.staffAccess.findAll({ limit: 2000 })).records;
}
function findByEmail(rows: StaffRow[], email: string) {
  return rows.filter(row => row.email?.trim().toLowerCase() === email);
}
function roleFromInput(input: ScimUserInput) {
  return input.userType ?? input.role;
}
async function saveUser(input: ScimUserInput, existing?: StaffRow) {
  const email = normalizeEmail(input) ?? existing?.email?.trim().toLowerCase();
  if (!email) return { error: scimError(400, 'A valid email address is required in userName or emails.') };
  const rows = await allStaffRows();
  const collisions = findByEmail(rows, email).filter(row => row.id !== existing?.id);
  if (collisions.length) return { error: scimError(409, 'A staff record already uses this email address.', 'uniqueness') };
  if (findByEmail(rows, email).length > 1) return { error: scimError(409, 'Duplicate staff records exist for this email. Resolve them before provisioning.') };

  const role = parseRole(roleFromInput(input), email, existing?.role ?? undefined);
  if (!role) return { error: scimError(400, 'userType must be Admin or Teacher.') };
  const active = typeof input.active === 'boolean' ? input.active : true;
  if (email === BOOTSTRAP_ADMIN_EMAIL && !active) return { error: scimError(400, 'The initial administrator cannot be deactivated.') };
  const record = {
    email,
    entraObjectId: existing?.entraObjectId ?? null,
    role,
    accessStatus: active ? 'Active' : 'Revoked',
    courseAssignments: existing ? ids(existing.courseAssignments) : [],
    addedByEmail: existing?.addedByEmail ?? 'Okta SCIM',
  };
  if (existing) {
    await zite.staffAccess.update({ id: existing.id, record });
    return { row: { ...existing, ...record } as StaffRow, created: false };
  }
  const created = await zite.staffAccess.create({ record });
  return { row: created, created: true };
}
async function readBody(request: Request): Promise<ScimUserInput | Response> {
  try {
    const value = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) return scimError(400, 'The SCIM body must be a JSON object.');
    return value as ScimUserInput;
  } catch {
    return scimError(400, 'The SCIM body is not valid JSON.');
  }
}
function parseIntParam(value: string | null, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export async function listScimUsers(request: Request) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const rows = await allStaffRows();
  const filter = new URL(request.url).searchParams.get('filter');
  const match = filter?.match(/^\s*(?:userName|emails\.value)\s+eq\s+['"]([^'"]+)['"]\s*$/i);
  const filtered = match ? findByEmail(rows, match[1].trim().toLowerCase()) : rows;
  const startIndex = parseIntParam(new URL(request.url).searchParams.get('startIndex'), 1, 1, 2000);
  const count = parseIntParam(new URL(request.url).searchParams.get('count'), 100, 0, 200);
  const Resources = filtered.slice(startIndex - 1, startIndex - 1 + count).map(resource);
  return json({ schemas: [LIST_SCHEMA], totalResults: filtered.length, startIndex, itemsPerPage: Resources.length, Resources });
}

export async function createScimUser(request: Request) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const email = normalizeEmail(body);
  if (!email) return scimError(400, 'A valid email address is required in userName or emails.');
  const matches = findByEmail(await allStaffRows(), email);
  if (matches.length > 1) return scimError(409, 'Duplicate staff records exist for this email. Resolve them before provisioning.');
  const saved = await saveUser(body, matches[0]);
  if ('error' in saved) return saved.error;
  return json(resource(saved.row), matches[0] ? 200 : 201);
}

export async function getScimUser(request: Request, id: string) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const row = await zite.staffAccess.findOne({ id });
  return row ? json(resource(row)) : scimError(404, 'No user exists with this SCIM ID.');
}

function patchInput(body: ScimUserInput, existing: StaffRow): ScimUserInput | Response {
  const input: ScimUserInput = { userName: existing.email, userType: existing.role, active: existing.accessStatus === 'Active' };
  const operations = (body as { Operations?: Array<{ op?: string; path?: string; value?: unknown }> }).Operations ?? [];
  if (!Array.isArray(operations)) return scimError(400, 'SCIM PATCH Operations must be an array.');
  for (const operation of operations) {
    const op = operation.op?.toLowerCase();
    if (!['add', 'replace', 'remove'].includes(op ?? '')) return scimError(400, 'SCIM PATCH operation must be add, replace, or remove.');
    if (op === 'remove') continue;
    const path = operation.path?.toLowerCase();
    if (!path && operation.value && typeof operation.value === 'object') Object.assign(input, operation.value);
    else if (path === 'active') input.active = operation.value;
    else if (path === 'usertype' || path === 'role') input.userType = operation.value;
    else if (path === 'username') input.userName = operation.value;
    else if (path === 'emails' || path?.startsWith('emails[')) {
      const value = operation.value;
      if (typeof value === 'string') input.emails = [{ value }];
      else if (Array.isArray(value)) input.emails = value as ScimUserInput['emails'];
      else if (value && typeof value === 'object') input.emails = [value as { value?: unknown; primary?: unknown }];
    }
  }
  return input;
}

export async function updateScimUser(request: Request, id: string, patch: boolean) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const existing = await zite.staffAccess.findOne({ id });
  if (!existing) return scimError(404, 'No user exists with this SCIM ID.');
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const input = patch ? patchInput(body, existing) : body;
  if (input instanceof Response) return input;
  const saved = await saveUser(input, existing);
  if ('error' in saved) return saved.error;
  return json(resource(saved.row));
}

export async function deleteScimUser(request: Request, id: string) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const existing = await zite.staffAccess.findOne({ id });
  if (!existing) return scimError(404, 'No user exists with this SCIM ID.');
  const email = existing.email?.trim().toLowerCase();
  if (email === BOOTSTRAP_ADMIN_EMAIL) return scimError(400, 'The initial administrator cannot be deactivated.');
  await zite.staffAccess.update({ id, record: { accessStatus: 'Revoked' } });
  return new Response(null, { status: 204 });
}

export function scimSchemas(request: Request) {
  const denied = requireAuth(request);
  if (denied) return denied;
  const schema = {
    id: USER_SCHEMA,
    name: 'User',
    description: 'TrueLearners Staff Portal user. Map Okta userType to Admin or Teacher.',
    attributes: [
      { name: 'userName', type: 'string', multiValued: false, required: true, caseExact: false, mutability: 'readWrite', returned: 'always', uniqueness: 'server' },
      { name: 'displayName', type: 'string', multiValued: false, required: false, caseExact: false, mutability: 'readWrite', returned: 'default' },
      { name: 'active', type: 'boolean', multiValued: false, required: false, mutability: 'readWrite', returned: 'default' },
      { name: 'userType', type: 'string', multiValued: false, required: true, caseExact: false, mutability: 'readWrite', returned: 'default', canonicalValues: ['Admin', 'Teacher'] },
      { name: 'emails', type: 'complex', multiValued: true, required: false, subAttributes: [{ name: 'value', type: 'string' }, { name: 'type', type: 'string' }, { name: 'primary', type: 'boolean' }] },
    ],
    meta: { resourceType: 'Schema', location: `${baseUrl()}/Schemas/${encodeURIComponent(USER_SCHEMA)}` },
  };
  return json({ schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'], totalResults: 1, Resources: [schema] });
}

export function scimResourceTypes(request: Request) {
  const denied = requireAuth(request);
  if (denied) return denied;
  return json({
    schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
    totalResults: 1,
    Resources: [{
      id: 'User',
      name: 'User',
      endpoint: '/Users',
      schema: USER_SCHEMA,
      meta: { resourceType: 'ResourceType', location: `${baseUrl()}/ResourceTypes/User` },
    }],
  });
}

export function scimServiceProviderConfig(request: Request) {
  const denied = requireAuth(request);
  if (denied) return denied;
  return json({
    schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer Token', description: 'Bearer token supplied in the Authorization header.', primary: true }],
    meta: { location: `${baseUrl()}/ServiceProviderConfig`, resourceType: 'ServiceProviderConfig' },
  });
}
