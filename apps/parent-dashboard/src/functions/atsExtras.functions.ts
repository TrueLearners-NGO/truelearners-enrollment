import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireHiringAdmin } from '../lib/ats.server';
import { defaultPipelineStages, defaultScorecardCriteria, displayStage, ensureJobPipelineSetup, linkedIds, moveApplicationForAdmin } from '../lib/atsExtras.server';

const stageSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(80), kind: z.enum(['Standard', 'Hired', 'Rejected', 'Withdrawn']), requireScorecard: z.boolean(), delayHours: z.number().int().min(0).max(168) });
const criterionSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(100), description: z.string().max(500), scale: z.union([z.literal(4), z.literal(5)]) });

export const getJobHiringConfig = publicFn({ method: 'POST', description: 'Loads configurable stages and scorecard rubrics for a job' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    if (!await zite.jobs.findOne({ id: data.jobId })) throw new ZiteError('NOT_FOUND', 'Job not found.');
    await ensureJobPipelineSetup(data.jobId);
    const [stageRows, criteriaRows] = await Promise.all([
      zite.pipelineStages.findAll({ filters: { job: data.jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 200 }),
      zite.scorecardCriteria.findAll({ filters: { job: data.jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
    ]);
    return {
      stages: stageRows.records.map(row => ({ id: row.id, name: row.stageName ?? '', kind: row.stageKind ?? 'Standard', requireScorecard: Boolean(row.requireScorecard), delayHours: Number(row.rejectionDelayHours ?? 0) })),
      criteria: criteriaRows.records.map(row => ({ id: row.id, name: row.criterionName ?? '', description: row.description ?? '', scale: row.ratingScale === 4 ? 4 : 5 })),
      defaults: { stages: defaultPipelineStages.length, criteria: defaultScorecardCriteria.length },
    };
  });

export const saveJobHiringConfig = publicFn({ method: 'POST', description: 'Saves job-specific stages and interview evaluation criteria' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string(), stages: z.array(stageSchema).min(2).max(20), criteria: z.array(criterionSchema).max(30) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const names = data.stages.map(item => item.name.toLowerCase());
    if (new Set(names).size !== names.length) throw new ZiteError('BAD_REQUEST', 'Stage names must be unique.');
    if (data.stages.filter(item => item.kind === 'Hired').length !== 1 || data.stages.filter(item => item.kind === 'Rejected').length !== 1) throw new ZiteError('BAD_REQUEST', 'Keep one Hired stage and one Rejected stage.');
    const [oldStages, oldCriteria, applications] = await Promise.all([
      zite.pipelineStages.findAll({ filters: { job: data.jobId }, limit: 200 }),
      zite.scorecardCriteria.findAll({ filters: { job: data.jobId }, limit: 100 }),
      zite.applications.findAll({ filters: { job: data.jobId }, limit: 2000 }),
    ]);
    if (applications.hasMore && oldStages.records.some(stage => { const replacement = data.stages.find(item => item.id === stage.id); return !replacement || replacement.name !== stage.stageName; })) throw new ZiteError('BAD_REQUEST', 'This job has more than 2,000 applications. Move or rename stages only after narrowing the application count.');
    for (const stage of oldStages.records) {
      const replacement = data.stages.find(item => item.id === stage.id);
      const usedRows = applications.records.filter(row => displayStage(row.stage ?? 'Applied') === (stage.stageName ?? ''));
      if (!replacement && usedRows.length) throw new ZiteError('CONFLICT', `Move ${usedRows.length} candidate(s) out of “${stage.stageName}” before removing it.`);
      if (replacement && replacement.name !== stage.stageName && usedRows.length) {
        if (applications.hasMore) throw new ZiteError('BAD_REQUEST', 'This job has more than 2,000 applications. Rename the stage after moving candidates out of it.');
        await Promise.all(usedRows.map(row => zite.applications.update({ id: row.id, record: { stage: replacement.name } })));
      }
    }
    const oldStageIds = new Set(oldStages.records.map(row => row.id));
    for (const [index, stage] of data.stages.entries()) {
      const record = { stageName: stage.name, job: data.jobId, sortOrder: index, stageKind: stage.kind, requireScorecard: stage.requireScorecard, rejectionDelayHours: stage.delayHours };
      if (stage.id && oldStageIds.has(stage.id)) await zite.pipelineStages.update({ id: stage.id, record });
      else await zite.pipelineStages.create({ record });
    }
    for (const old of oldStages.records) if (!data.stages.some(stage => stage.id === old.id)) await zite.pipelineStages.delete({ id: old.id });
    const oldCriterionIds = new Set(oldCriteria.records.map(row => row.id));
    for (const [index, criterion] of data.criteria.entries()) {
      const record = { criterionName: criterion.name, job: data.jobId, description: criterion.description, sortOrder: index, ratingScale: criterion.scale };
      if (criterion.id && oldCriterionIds.has(criterion.id)) await zite.scorecardCriteria.update({ id: criterion.id, record });
      else await zite.scorecardCriteria.create({ record });
    }
    for (const old of oldCriteria.records) if (!data.criteria.some(item => item.id === old.id)) await zite.scorecardCriteria.delete({ id: old.id });
    return { saved: true };
  });

export const listCandidateEmailTemplates = publicFn({ method: 'POST', description: 'Lists email templates recruiters can use with candidates' })
  .validator(z.object({ accessToken: z.string().min(1) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const { records } = await zite.atsEmailTemplates.findAll({ sort: [{ field: 'templateName', direction: 'asc' }], limit: 500 });
    return records.map(row => ({ id: row.id, name: row.templateName ?? '', subject: row.subject ?? '', body: row.body ?? '', category: row.category ?? 'Candidate Update', active: row.active !== false }));
  });

export const saveCandidateEmailTemplate = publicFn({ method: 'POST', description: 'Creates or updates a reusable candidate email template' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string().optional(), name: z.string().trim().min(1).max(120), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(8000), category: z.enum(['Candidate Update', 'Rejection', 'Interview Request']), active: z.boolean() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    const record = { templateName: data.name, subject: data.subject, body: data.body, category: data.category, active: data.active };
    if (data.id) await zite.atsEmailTemplates.update({ id: data.id, record });
    else await zite.atsEmailTemplates.create({ record });
    return { saved: true, updatedBy: admin.email };
  });

export const deleteCandidateEmailTemplate = publicFn({ method: 'POST', description: 'Removes a reusable candidate email template' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string() }))
  .handler(async ({ data }) => { await requireHiringAdmin(data.accessToken); await zite.atsEmailTemplates.delete({ id: data.id }); });

export const saveApplicantTags = publicFn({ method: 'POST', description: 'Updates talent-pool tags on an applicant profile' })
  .validator(z.object({ accessToken: z.string().min(1), applicantId: z.string(), tags: z.array(z.string().trim().min(1).max(40)).max(20) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const applicant = await zite.applicants.findOne({ id: data.applicantId });
    if (!applicant) throw new ZiteError('NOT_FOUND', 'Applicant not found.');
    await zite.applicants.update({ id: data.applicantId, record: { talentTags: [...new Set(data.tags)] } });
  });

export const getCandidateDuplicates = publicFn({ method: 'POST', description: 'Finds prior applications for the same email or LinkedIn profile' })
  .validator(z.object({ accessToken: z.string().min(1), applicationId: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const application = await zite.applications.findOne({ id: data.applicationId });
    if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
    const applicant = await zite.applicants.findOne({ id: linkedIds(application.applicant)[0] });
    if (!applicant) return [];
    const result = await zite.sql({
      query: `SELECT a.id, a."stage", a."submittedAt", j."title" AS "jobTitle", (SELECT string_agg(act."message", E'\\n') FROM "ApplicationActivityApplications" al JOIN "ApplicationActivity" act ON act.id = al."applicationActivityId" WHERE al."applicationsId" = a.id AND act."kind" = 'Private Note') AS "privateNotes" FROM "Applications" a JOIN "ApplicantsApplications" pal ON pal."applicationsId" = a.id JOIN "Applicants" p ON p.id = pal."applicantsId" LEFT JOIN "ApplicationsJobs" jal ON jal."applicationsId" = a.id LEFT JOIN "Jobs" j ON j.id = jal."jobsId" WHERE a.id <> $1 AND (LOWER(p."email") = LOWER($2) OR ($3 <> '' AND LOWER(p."linkedInUrl") = LOWER($3))) ORDER BY a."submittedAt" DESC LIMIT 100`,
      params: [application.id, applicant.email ?? '', applicant.linkedInUrl ?? ''],
    });
    return result.rows.map(row => ({ id: String(row.id), stage: displayStage(String(row.stage ?? 'Applied')), submittedAt: String(row.submittedAt ?? ''), jobTitle: String(row.jobTitle ?? 'Opportunity'), privateNotes: String(row.privateNotes ?? '') }));
  });

export const getApplicationScorecards = publicFn({ method: 'POST', description: 'Loads a recruiter’s scorecard and reveals peer feedback after their submission' })
  .validator(z.object({ accessToken: z.string().min(1), applicationId: z.string() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    const application = await zite.applications.findOne({ id: data.applicationId });
    if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
    const jobId = linkedIds(application.job)[0];
    if (!jobId) return { criteria: [], own: null, peerScorecards: [], revealed: false };
    await ensureJobPipelineSetup(jobId);
    const [criteria, scorecards] = await Promise.all([
      zite.scorecardCriteria.findAll({ filters: { job: jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
      zite.interviewScorecards.findAll({ filters: { application: data.applicationId }, sort: [{ field: 'submittedAt', direction: 'asc' }], limit: 100 }),
    ]);
    const own = scorecards.records.find(row => row.interviewerEmail?.toLowerCase() === admin.email.toLowerCase());
    const revealed = Boolean(own?.submitted);
    return {
      criteria: criteria.records.map(row => ({ id: row.id, name: row.criterionName ?? '', description: row.description ?? '', scale: row.ratingScale === 4 ? 4 : 5 })),
      own: own ? { id: own.id, ratings: own.ratingsJson ?? '{}', recommendation: own.recommendation ?? '', notes: own.overallNotes ?? '', submitted: Boolean(own.submitted) } : null,
      peerScorecards: revealed ? scorecards.records.filter(row => row.id !== own?.id && row.submitted).map(row => ({ interviewer: row.interviewerEmail ?? '', ratings: row.ratingsJson ?? '{}', recommendation: row.recommendation ?? '', notes: row.overallNotes ?? '', submittedAt: row.submittedAt ?? '' })) : [],
      revealed,
    };
  });

export const saveApplicationScorecard = publicFn({ method: 'POST', description: 'Saves or submits the signed-in recruiter’s private interview scorecard' })
  .validator(z.object({ accessToken: z.string().min(1), applicationId: z.string(), ratings: z.record(z.string(), z.number().int().min(1).max(5)), recommendation: z.enum(['Strong No', 'No', 'Yes', 'Strong Yes']), notes: z.string().max(4000), submit: z.boolean() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    const application = await zite.applications.findOne({ id: data.applicationId });
    if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
    const [existing, criteria] = await Promise.all([
      zite.interviewScorecards.findAll({ filters: { application: data.applicationId, interviewerEmail: admin.email }, limit: 1 }),
      zite.scorecardCriteria.findAll({ filters: { job: linkedIds(application.job)[0] }, limit: 100 }),
    ]);
    const scales = new Map(criteria.records.map(row => [row.id, row.ratingScale === 4 ? 4 : 5]));
    if (data.submit && criteria.records.some(row => data.ratings[row.id] == null)) throw new ZiteError('BAD_REQUEST', 'Rate every rubric item before submitting.');
    for (const [criterionId, rating] of Object.entries(data.ratings)) {
      const scale = scales.get(criterionId);
      if (!scale || rating > scale) throw new ZiteError('BAD_REQUEST', 'A rating is outside this job’s scorecard.');
    }
    const record = { scorecardLabel: `${data.applicationId} — ${admin.email}`, application: data.applicationId, interviewerEmail: admin.email, ratingsJson: JSON.stringify(data.ratings), recommendation: data.recommendation, overallNotes: data.notes, submitted: data.submit, submittedAt: data.submit ? new Date().toISOString() : null };
    if (existing.records[0]) await zite.interviewScorecards.update({ id: existing.records[0].id, record });
    else await zite.interviewScorecards.create({ record });
    return { submitted: data.submit };
  });

export const moveApplicationsInBulk = publicFn({ method: 'POST', description: 'Moves up to 20 candidates to a stage in one recruiter action' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string(), applicationIds: z.array(z.string()).min(1).max(20), stage: z.string().trim().min(1).max(80), message: z.string().max(3000).optional(), emailApplicant: z.boolean(), emailTemplateId: z.string().optional(), sendDelayHours: z.number().int().min(0).max(168).optional() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    if (new Set(data.applicationIds).size !== data.applicationIds.length) throw new ZiteError('BAD_REQUEST', 'Remove duplicate candidates from the selection.');
    const selected = await zite.applications.findAll({ filters: { id: { in: data.applicationIds } }, limit: 20 });
    if (selected.records.length !== data.applicationIds.length || selected.records.some(row => !linkedIds(row.job).includes(data.jobId))) throw new ZiteError('BAD_REQUEST', 'Every selected candidate must belong to this job. Refresh the pipeline and try again.');
    await ensureJobPipelineSetup(data.jobId);
    const allowed = await zite.pipelineStages.findOne({ filters: { job: data.jobId, stageName: data.stage } });
    if (!allowed) throw new ZiteError('BAD_REQUEST', 'Choose a stage configured for this job.');
    const outcomes: { applicationId: string; previousStage: string; stage: string }[] = [];
    for (const applicationId of data.applicationIds) outcomes.push(await moveApplicationForAdmin({ applicationId, stage: data.stage, adminEmail: admin.email, message: data.message, emailApplicant: data.emailApplicant, emailTemplateId: data.emailTemplateId, sendDelayHours: data.sendDelayHours }));
    return { moved: outcomes.length };
  });

export const listPipelineCandidates = publicFn({ method: 'POST', description: 'Searches a job’s pipeline including parsed resume text' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string(), query: z.string().max(300).optional().default('') }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    await ensureJobPipelineSetup(data.jobId);
    const terms = data.query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
    const where = terms.map((_, index) => `(p."fullName" ILIKE $${index + 2} OR p."email" ILIKE $${index + 2} OR p."resumeText" ILIKE $${index + 2} OR p."linkedInUrl" ILIKE $${index + 2} OR p."talentTags"::text ILIKE $${index + 2})`).join(' AND ');
    const result = await zite.sql({ query: `SELECT a.id, a."stage", a."submittedAt", a."availabilitySummary", a."rating", p.id AS "applicantId", p."fullName", p."email", p."linkedInUrl", p."talentTags" FROM "Applications" a LEFT JOIN "ApplicationsJobs" jl ON jl."applicationsId" = a.id LEFT JOIN "ApplicantsApplications" pal ON pal."applicationsId" = a.id LEFT JOIN "Applicants" p ON p.id = pal."applicantsId" WHERE jl."jobsId" = $1 ${where ? `AND ${where}` : ''} ORDER BY a."submittedAt" DESC LIMIT 500`, params: [data.jobId, ...terms.map(term => `%${term}%`)] });
    const stageRows = await zite.pipelineStages.findAll({ filters: { job: data.jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 200 });
    return {
      stages: stageRows.records.map(row => ({ name: row.stageName ?? '', kind: row.stageKind ?? 'Standard', requireScorecard: Boolean(row.requireScorecard), delayHours: Number(row.rejectionDelayHours ?? 0) })),
      candidates: result.rows.map(row => ({ id: String(row.id), applicantId: String(row.applicantId ?? ''), stage: displayStage(String(row.stage ?? 'Applied')), submittedAt: String(row.submittedAt ?? ''), availability: String(row.availabilitySummary ?? ''), rating: Number(row.rating ?? 0), name: String(row.fullName ?? 'Applicant'), email: String(row.email ?? ''), linkedInUrl: String(row.linkedInUrl ?? ''), tags: Array.isArray(row.talentTags) ? row.talentTags.map(String) : [] })),
    };
  });
