import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { sendTransactionalEmail } from '../lib/email.server';
import { ids, requireHiringAdmin, toPublicJob } from '../lib/ats.server';
import { getApplicantSession } from '../lib/clerk.server';
import { recordReferralEvent } from '../lib/referralEvents.server';
import { displayStage, ensureJobPipelineSetup, moveApplicationForAdmin } from '../lib/atsExtras.server';
import type { ReferralAttribution } from '../lib/referral';

const availabilitySchema = z.object({ days: z.array(z.string()), slots: z.record(z.string(), z.array(z.string())) });
const answerSchema = z.record(z.string(), z.unknown());
const starts = ['4:00', '4:30', '5:00', '5:30', '6:00', '6:30', '7:00'];
const referralSchema = z.object({
  referralSource: z.string().trim().max(180).optional().default('Direct'),
  referrerHost: z.string().trim().max(255).optional().default(''),
  landingPath: z.string().trim().max(300).optional().default('/'),
  utmSource: z.string().trim().max(180).optional().default(''),
  utmMedium: z.string().trim().max(180).optional().default(''),
  utmCampaign: z.string().trim().max(180).optional().default(''),
});

export const listPublishedJobs = publicFn({ method: 'GET', description: 'Lists published TrueLearners opportunities for the public job board' })
  .handler(async () => {
    const { records } = await zite.jobs.findAll({ filters: { status: 'Published' }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 500 });
    return records.map(toPublicJob);
  });

export const getPublishedJob = publicFn({ method: 'GET', description: 'Shows a published opportunity and its application questions' })
  .validator(z.object({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const job = await zite.jobs.findOne({ id: data.id });
    if (!job || job.status !== 'Published' || (job.closesOn && Date.parse(job.closesOn) < Date.now())) return null;
    const { records } = await zite.applicationQuestions.findAll({ filters: { job: job.id }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 });
    return { ...toPublicJob(job), questions: records.map(question => ({
      id: question.id, label: question.label ?? '', type: question.questionType ?? 'Short Answer',
      options: (question.options ?? '').split('\n').map(value => value.trim()).filter(Boolean),
      helpText: question.helpText ?? '', required: Boolean(question.required),
    })) };
  });

export const submitJobApplication = publicFn({ method: 'POST', description: 'Submits a Clerk-authenticated applicant’s answers for one published opportunity' })
  .validator(z.object({ jobId: z.string().min(1), sessionToken: z.string().regex(/^[a-f0-9]{64}$/), answers: answerSchema, phone: z.string().trim().max(50).optional().default(''), linkedInUrl: z.string().trim().max(300).optional().default(''), resumeText: z.string().max(60000).optional().default(''), parsedResumeProfile: z.string().max(12000).optional().default('') }).merge(referralSchema))
  .handler(async ({ data }) => {
    const applicant = await getApplicantSession(data.sessionToken);
    const email = (applicant.email ?? '').trim().toLowerCase();
    const job = await zite.jobs.findOne({ id: data.jobId });
    if (!job || job.status !== 'Published' || (job.closesOn && Date.parse(job.closesOn) < Date.now())) throw new ZiteError('NOT_FOUND', 'This opportunity is no longer accepting applications.');
    const questions = await zite.applicationQuestions.findAll({ filters: { job: job.id }, limit: 100 });
    for (const question of questions.records) {
      const answer = data.answers[question.id];
      if (question.required && (answer == null || answer === '' || (Array.isArray(answer) && answer.length === 0))) throw new ZiteError('BAD_REQUEST', `Please answer “${question.label ?? 'the required question'}”.`);
      if (question.questionType === 'Weekly Availability' && answer != null) {
        const parsed = availabilitySchema.safeParse(answer);
        if (!parsed.success) throw new ZiteError('BAD_REQUEST', 'Please complete your weekly availability.');
        const allowedDays = (question.options ?? '').split('\n').map(value => value.trim()).filter(Boolean);
        if (question.required && parsed.data.days.length === 0) throw new ZiteError('BAD_REQUEST', 'Choose at least one day for your availability.');
        if (parsed.data.days.some(day => allowedDays.length > 0 && !allowedDays.includes(day))) throw new ZiteError('BAD_REQUEST', 'Choose only the days listed on this application.');
        for (const day of parsed.data.days) {
          const selected = new Set(parsed.data.slots[day] ?? []);
          if ([...selected].some(time => !starts.includes(time)) || !starts.some((time, index) => index < starts.length - 1 && selected.has(time) && selected.has(starts[index + 1]))) throw new ZiteError('BAD_REQUEST', `${day} needs at least one continuous hour. Choose two neighboring half-hour slots.`);
        }
      }
    }
    if (data.phone || data.linkedInUrl || data.resumeText || data.parsedResumeProfile) {
      await zite.applicants.update({ id: applicant.id, record: {
        ...(data.phone ? { phone: data.phone } : {}),
        ...(data.linkedInUrl ? { linkedInUrl: data.linkedInUrl } : {}),
        ...(data.resumeText ? { resumeText: data.resumeText } : {}),
        ...(data.parsedResumeProfile ? { parsedResumeProfile: data.parsedResumeProfile } : {}),
      } });
    }
    const existing = await zite.applications.findAll({ filters: { job: job.id }, limit: 2000 });
    const prior = existing.records.find(row => ids(row.applicant).includes(applicant.id));
    if (prior) return { applicationId: prior.id, alreadyApplied: true };
    const availabilityQuestion = questions.records.find(question => question.questionType === 'Weekly Availability');
    const availability = availabilityQuestion ? data.answers[availabilityQuestion.id] : null;
    const availabilitySummary = availability && availabilitySchema.safeParse(availability).success
      ? (availability as z.infer<typeof availabilitySchema>).days.map(day => `${day}: ${(availability as z.infer<typeof availabilitySchema>).slots[day]?.join(', ') ?? ''}`).join(' · ')
      : '';
    const uploadedFiles = Object.values(data.answers).flatMap(value => value && typeof value === 'object' && 'url' in value && typeof value.url === 'string' ? [{ url: value.url, filename: 'filename' in value && typeof value.filename === 'string' ? value.filename : 'application-file' }] : []);
    const application = await zite.applications.create({ record: { job: job.id, applicant: applicant.id, stage: 'Applied', answers: JSON.stringify({ ...data.answers, _questionSnapshots: questions.records.map(question => ({ id: question.id, label: question.label ?? '', type: question.questionType ?? 'Short Answer' })) }), availabilitySummary, attachments: uploadedFiles, stageUpdatedAt: new Date().toISOString(), rating: null } });
    await zite.applicationActivity.create({ record: { application: application.id, message: 'Application submitted.', kind: 'Stage Change', visibleToApplicant: true, fromStage: '', toStage: 'Applied', authorEmail: email } });
    const attribution: ReferralAttribution = { referralSource: data.referralSource, referrerHost: data.referrerHost, landingPath: data.landingPath, utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign };
    try { await recordReferralEvent('Opportunities ATS', 'ATS Application', attribution); } catch (error) { console.error('ATS application referral event could not be recorded', error); }
    try {
      await sendTransactionalEmail({ to: email, subject: `Application received: ${job.title ?? 'TrueLearners opportunity'}`, text: `Thank you for applying for ${job.title ?? 'a TrueLearners opportunity'}. Your application has been received. You can check its progress from My applications.`, layout: 'plain' });
      await sendTransactionalEmail({ to: 'admin@truelearners.org', subject: `New application: ${job.title ?? 'TrueLearners opportunity'}`, text: `${applicant.fullName || email} (${email}) applied for ${job.title ?? 'a TrueLearners opportunity'}.`, layout: 'plain' });
    } catch (error) { console.error('Application notification email failed', error); }
    return { applicationId: application.id, alreadyApplied: false };
  });

export const listMyApplications = publicFn({ method: 'POST', description: 'Lists applications belonging to the signed-in Clerk applicant' })
  .validator(z.object({ sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const applicant = await getApplicantSession(data.sessionToken);
    const { records } = await zite.applications.findAll({ filters: { applicant: applicant.id }, sort: [{ field: 'submittedAt', direction: 'desc' }], limit: 200 });
    return Promise.all(records.map(async application => {
      const jobId = ids(application.job)[0] ?? '';
      const [job, activity] = await Promise.all([zite.jobs.findOne({ id: jobId }), zite.applicationActivity.findAll({ filters: { application: application.id, visibleToApplicant: true }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 25 })]);
      if (jobId) await ensureJobPipelineSetup(jobId);
      const stageRows = jobId ? (await zite.pipelineStages.findAll({ filters: { job: jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 200 })).records : [];
      return { id: application.id, stage: displayStage(application.stage ?? 'Applied'), stageNames: stageRows.filter(row => !['Rejected', 'Withdrawn'].includes(row.stageKind ?? '')).map(row => row.stageName ?? ''), submittedAt: application.submittedAt ?? '', jobTitle: job?.title ?? 'Opportunity', jobId, answersJson: application.answers || '{}', updates: activity.records.map(row => ({ message: row.message ?? '', createdAt: row.createdAt ?? '' })) };
    }));
  });

export const withdrawMyApplication = publicFn({ method: 'POST', description: 'Withdraws one application owned by the Clerk-authenticated applicant' })
  .validator(z.object({ id: z.string().min(1), sessionToken: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const applicant = await getApplicantSession(data.sessionToken);
    const application = await zite.applications.findOne({ id: data.id });
    if (!application || !ids(application.applicant).includes(applicant.id)) throw new ZiteError('NOT_FOUND', 'Application not found.');
    if (application.stage === 'Hired') throw new ZiteError('BAD_REQUEST', 'A hired application can’t be withdrawn here.');
    await zite.applications.update({ id: application.id, record: { stage: 'Withdrawn', stageUpdatedAt: new Date().toISOString() } });
    await zite.applicationActivity.create({ record: { application: application.id, message: 'Applicant withdrew this application.', kind: 'Stage Change', visibleToApplicant: true, fromStage: application.stage ?? '', toStage: 'Withdrawn', authorEmail: applicant.email ?? '' } });
  });

export const getAdminOverview = publicFn({ method: 'POST', description: 'Shows jobs and application totals to a verified hiring administrator' })
  .validator(z.object({ accessToken: z.string().min(1) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const result = await zite.sql({ query: `SELECT j.id, j."title", j."jobType", j."team", j."location", j."commitment", j."openings", j."status", j."closesOn", j.created_at AS "createdAt", COUNT(DISTINCT a.id) AS "applicationCount", COUNT(DISTINCT a.id) FILTER (WHERE a."stage" IN ('New', 'Applied')) AS "newCount", COUNT(DISTINCT a.id) FILTER (WHERE a."stage" = 'Hired') AS "hiredCount" FROM "Jobs" j LEFT JOIN "ApplicationsJobs" jl ON jl."jobsId" = j.id LEFT JOIN "Applications" a ON a.id = jl."applicationsId" GROUP BY j.id ORDER BY j.created_at DESC LIMIT 250` });
    const stats = await zite.sql({ query: `SELECT COUNT(*) AS "applications", COUNT(*) FILTER (WHERE "stage" IN ('New', 'Applied')) AS "new", COUNT(*) FILTER (WHERE "stage" = 'Interview') AS "interview", COUNT(*) FILTER (WHERE "stage" = 'Hired' AND "stageUpdatedAt" >= date_trunc('month', CURRENT_DATE)) AS "hiredThisMonth" FROM "Applications"` });
    const totals = stats.rows[0];
    return { jobs: result.rows.map(row => ({ id: String(row.id), title: String(row.title ?? ''), jobType: String(row.jobType ?? 'Volunteer'), team: String(row.team ?? ''), location: String(row.location ?? ''), commitment: String(row.commitment ?? ''), status: String(row.status ?? 'Draft'), openings: Number(row.openings ?? 0), applicationCount: Number(row.applicationCount ?? 0), newCount: Number(row.newCount ?? 0), hiredCount: Number(row.hiredCount ?? 0), closesOn: row.closesOn ? String(row.closesOn) : null })), stats: { applications: Number(totals?.applications ?? 0), new: Number(totals?.new ?? 0), interview: Number(totals?.interview ?? 0), hiredThisMonth: Number(totals?.hiredThisMonth ?? 0) } };
  });

export const saveJob = publicFn({ method: 'POST', description: 'Creates or updates a job posting for a verified hiring administrator' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string().optional(), title: z.string().trim().min(3).max(160), jobType: z.enum(['Volunteer', 'Paid', 'Internship']), team: z.string().trim().min(1).max(100), location: z.string().trim().max(120), commitment: z.string().trim().max(120), summary: z.string().trim().max(500), description: z.string().max(12000), openings: z.number().int().min(0).max(999), closesOn: z.string().nullable(), status: z.enum(['Draft', 'Published', 'Closed']) }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    if (data.id) {
      const old = await zite.jobs.findOne({ id: data.id });
      if (!old) throw new ZiteError('NOT_FOUND', 'Job not found.');
      await zite.jobs.update({ id: data.id, record: { title: data.title, jobType: data.jobType, team: data.team, location: data.location, commitment: data.commitment, summary: data.summary, description: data.description, openings: data.openings, closesOn: data.closesOn, status: data.status, ...(data.status === 'Published' && old.status !== 'Published' ? { publishedAt: new Date().toISOString() } : {}) } });
      return { id: data.id };
    }
    const created = await zite.jobs.create({ record: { title: data.title, jobType: data.jobType, team: data.team, location: data.location, commitment: data.commitment, summary: data.summary, description: data.description, openings: data.openings, closesOn: data.closesOn, status: data.status, publishedAt: data.status === 'Published' ? new Date().toISOString() : null } });
    await zite.applicationQuestions.create({ record: { label: 'When are you available?', job: created.id, questionType: 'Weekly Availability', options: 'Monday\nTuesday\nWednesday\nThursday\nFriday', helpText: 'Choose your days and at least one continuous hour (two consecutive half-hour slots) for each day. For other times, email admin@truelearners.org.', required: true, sortOrder: 0 } });
    await ensureJobPipelineSetup(created.id);
    if (admin.email === 'admin@truelearners.org') await zite.hiringAdmins.bulkCreate({ records: [{ email: admin.email, name: admin.name, microsoftObjectId: admin.objectId, accessStatus: 'Active', addedBy: 'System' }], matchOn: ['email'] });
    return { id: created.id };
  });

export const setJobStatus = publicFn({ method: 'POST', description: 'Changes whether a job is published, draft, or closed' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string(), status: z.enum(['Draft', 'Published', 'Closed']) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const job = await zite.jobs.findOne({ id: data.id });
    if (!job) throw new ZiteError('NOT_FOUND', 'Job not found.');
    await zite.jobs.update({ id: data.id, record: { status: data.status, ...(data.status === 'Published' && job.status !== 'Published' ? { publishedAt: new Date().toISOString() } : {}) } });
  });

export const listPipeline = publicFn({ method: 'POST', description: 'Lists applicants and stages for a job’s hiring pipeline' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const result = await zite.sql({ query: `SELECT a.id, a."stage", a."submittedAt", a."availabilitySummary", a."rating", p."fullName", p."email" FROM "Applications" a LEFT JOIN "ApplicationsJobs" jl ON jl."applicationsId" = a.id LEFT JOIN "ApplicantsApplications" pal ON pal."applicationsId" = a.id LEFT JOIN "Applicants" p ON p.id = pal."applicantsId" WHERE jl."jobsId" = $1 ORDER BY a."submittedAt" DESC LIMIT 300`, params: [data.jobId] });
    return result.rows.map(row => ({ id: String(row.id), stage: String(row.stage ?? 'New'), submittedAt: String(row.submittedAt ?? ''), availability: String(row.availabilitySummary ?? ''), rating: Number(row.rating ?? 0), name: String(row.fullName ?? 'Applicant'), email: String(row.email ?? '') }));
  });

export const updateApplicationStage = publicFn({ method: 'POST', description: 'Moves an application to a configured hiring stage and records the change' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string(), stage: z.string().trim().min(1).max(80), sharedMessage: z.string().max(3000).optional(), emailApplicant: z.boolean().optional(), emailTemplateId: z.string().optional(), sendDelayHours: z.number().int().min(0).max(168).optional() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    await moveApplicationForAdmin({ applicationId: data.id, stage: data.stage, adminEmail: admin.email, message: data.sharedMessage, emailApplicant: data.emailApplicant, emailTemplateId: data.emailTemplateId, sendDelayHours: data.sendDelayHours });
  });

export const getAdminApplication = publicFn({ method: 'POST', description: 'Loads application answers, admin notes, and activity for hiring staff' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const application = await zite.applications.findOne({ id: data.id });
    if (!application) return null;
    const [applicant, job, activity] = await Promise.all([zite.applicants.findOne({ id: ids(application.applicant)[0] }), zite.jobs.findOne({ id: ids(application.job)[0] }), zite.applicationActivity.findAll({ filters: { application: application.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 100 })]);
    const questionRows = job ? (await zite.applicationQuestions.findAll({ filters: { job: job.id }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 })).records : [];
    const parsedAnswers = JSON.parse(application.answers || '{}') as Record<string, unknown>;
    const savedQuestions = z.array(z.object({ id: z.string(), label: z.string(), type: z.string() })).safeParse(parsedAnswers._questionSnapshots);
    const questionViews = savedQuestions.success && savedQuestions.data.length ? savedQuestions.data.map(saved => ({ ...saved, helpText: questionRows.find(row => row.id === saved.id)?.helpText ?? '' })) : questionRows.map(row => ({ id: row.id, label: row.label ?? '', type: row.questionType ?? '', helpText: row.helpText ?? '' }));
    return { id: application.id, jobId: ids(application.job)[0] ?? '', stage: displayStage(application.stage ?? 'Applied'), submittedAt: application.submittedAt ?? '', rating: application.rating ?? 0, answersJson: application.answers || '{}', availability: application.availabilitySummary ?? '', name: applicant?.fullName ?? 'Applicant', email: applicant?.email ?? '', jobTitle: job?.title ?? 'Opportunity', questions: questionViews, resumeText: applicant?.resumeText ?? '', parsedResumeProfile: applicant?.parsedResumeProfile ?? '', linkedInUrl: applicant?.linkedInUrl ?? '', tags: applicant?.talentTags ?? [], attachments: (application.attachments ?? []).map(file => ({ url: file.url, filename: file.originalName || file.filename })), applicantId: applicant?.id ?? '', activity: activity.records.map(row => ({ id: row.id, message: row.message ?? '', kind: row.kind ?? '', visible: Boolean(row.visibleToApplicant), createdAt: row.createdAt ?? '', author: row.authorEmail ?? '' })) };
  });

export const addApplicationActivity = publicFn({ method: 'POST', description: 'Adds a private note or applicant-visible update to an application' })
  .validator(z.object({ accessToken: z.string().min(1), applicationId: z.string(), message: z.string().trim().min(1).max(4000), kind: z.enum(['Private Note', 'Applicant Update']), visible: z.boolean() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    await zite.applicationActivity.create({ record: { application: data.applicationId, message: data.message, kind: data.kind, visibleToApplicant: data.visible, authorEmail: admin.email } });
  });

export const updateApplicationAnswers = publicFn({ method: 'POST', description: 'Updates applicant answers and logs the admin edit' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string(), answers: answerSchema, availabilitySummary: z.string().max(4000) }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    const application = await zite.applications.findOne({ id: data.id });
    if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
    await zite.applications.update({ id: data.id, record: { answers: JSON.stringify(data.answers), availabilitySummary: data.availabilitySummary } });
    await zite.applicationActivity.create({ record: { application: data.id, message: 'Application answers or availability were edited by an administrator.', kind: 'Answer Edit', visibleToApplicant: false, authorEmail: admin.email } });
  });