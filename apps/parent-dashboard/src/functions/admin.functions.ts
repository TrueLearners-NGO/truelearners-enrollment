import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireHiringAdmin } from '../lib/ats.server';
import { displayStage } from '../lib/atsExtras.server';

export const listApplicationsForTeam = publicFn({ method: 'POST', description: 'Searches candidate names, contact details, and parsed resumes across the hiring team' })
  .validator(z.object({ accessToken: z.string().min(1), query: z.string().max(300).optional().default('') }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const terms = data.query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
    const where = terms.map((_, index) => `(p."fullName" ILIKE $${index + 1} OR p."email" ILIKE $${index + 1} OR p."resumeText" ILIKE $${index + 1} OR p."linkedInUrl" ILIKE $${index + 1} OR p."talentTags"::text ILIKE $${index + 1})`).join(' AND ');
    const result = await zite.sql({ query: `SELECT a.id, a."stage", a."submittedAt", a."availabilitySummary", p."fullName", p."email", p."talentTags", j."title" AS "jobTitle" FROM "Applications" a LEFT JOIN "ApplicantsApplications" pal ON pal."applicationsId" = a.id LEFT JOIN "Applicants" p ON p.id = pal."applicantsId" LEFT JOIN "ApplicationsJobs" jal ON jal."applicationsId" = a.id LEFT JOIN "Jobs" j ON j.id = jal."jobsId" ${where ? `WHERE ${where}` : ''} ORDER BY a."submittedAt" DESC LIMIT 1000`, params: terms.map(term => `%${term}%`) });
    return result.rows.map(row => ({ id: String(row.id), stage: displayStage(String(row.stage ?? 'Applied')), submittedAt: String(row.submittedAt ?? ''), availability: String(row.availabilitySummary ?? ''), name: String(row.fullName ?? 'Applicant'), email: String(row.email ?? ''), jobTitle: String(row.jobTitle ?? 'Opportunity'), tags: Array.isArray(row.talentTags) ? row.talentTags.map(String) : [] }));
  });

export const listHiringAdmins = publicFn({ method: 'POST', description: 'Lists active and inactive hiring administrators' })
  .validator(z.object({ accessToken: z.string().min(1) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const { records } = await zite.hiringAdmins.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 500 });
    return records.map(row => ({ id: row.id, email: row.email ?? '', name: row.name ?? '', status: row.accessStatus ?? 'Inactive', builtIn: row.email?.toLowerCase() === 'admin@truelearners.org' }));
  });

export const saveHiringAdmin = publicFn({ method: 'POST', description: 'Adds a hiring administrator or changes their access status' })
  .validator(z.object({ accessToken: z.string().min(1), email: z.string().email(), name: z.string().trim().max(120), status: z.enum(['Active', 'Inactive']) }))
  .handler(async ({ data }) => {
    const acting = await requireHiringAdmin(data.accessToken);
    const email = data.email.trim().toLowerCase();
    if (email === 'admin@truelearners.org' && data.status !== 'Active') throw new ZiteError('BAD_REQUEST', 'The built-in hiring administrator cannot be deactivated.');
    await zite.hiringAdmins.bulkCreate({ records: [{ email, name: data.name || email, microsoftObjectId: null, accessStatus: data.status, addedBy: acting.email }], matchOn: ['email'] });
  });

export const updateApplicationRating = publicFn({ method: 'POST', description: 'Sets a private hiring-team rating for an application' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string(), rating: z.number().int().min(0).max(5) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    if (!await zite.applications.findOne({ id: data.id })) throw new ZiteError('NOT_FOUND', 'Application not found.');
    await zite.applications.update({ id: data.id, record: { rating: data.rating || null } });
  });
