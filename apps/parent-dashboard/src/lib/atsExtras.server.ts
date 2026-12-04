import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { sendTransactionalEmail } from './email.server';

export const defaultPipelineStages = [
  { name: 'Applied', kind: 'Standard', requireScorecard: false, delayHours: 0 },
  { name: 'Screening', kind: 'Standard', requireScorecard: false, delayHours: 0 },
  { name: 'Interview', kind: 'Standard', requireScorecard: true, delayHours: 0 },
  { name: 'Offer', kind: 'Standard', requireScorecard: false, delayHours: 0 },
  { name: 'Hired', kind: 'Hired', requireScorecard: false, delayHours: 0 },
  { name: 'Rejected', kind: 'Rejected', requireScorecard: false, delayHours: 0 },
  { name: 'Withdrawn', kind: 'Withdrawn', requireScorecard: false, delayHours: 0 },
] as const;

export const defaultScorecardCriteria = [
  { name: 'Role skills', description: 'Relevant experience and skills for this opportunity.' },
  { name: 'Communication', description: 'Clarity, listening, and collaboration.' },
  { name: 'Problem solving', description: 'Approach to reasoning through challenges.' },
  { name: 'Culture add', description: 'Perspective and strengths they would bring to the team.' },
] as const;

export const linkedIds = (value: string | string[] | undefined | null) => value == null ? [] : Array.isArray(value) ? value : [value];
export const displayStage = (stage: string) => ({ New: 'Applied', Reviewing: 'Screening', Offered: 'Offer' } as Record<string, string>)[stage] ?? stage;

export async function ensureJobPipelineSetup(jobId: string) {
  const [stageRows, criteriaRows, appStages] = await Promise.all([
    zite.pipelineStages.findAll({ filters: { job: jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 200 }),
    zite.scorecardCriteria.findAll({ filters: { job: jobId }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 }),
    zite.sql({ query: `SELECT DISTINCT a."stage" FROM "Applications" a JOIN "ApplicationsJobs" l ON l."applicationsId" = a.id WHERE l."jobsId" = $1 LIMIT 200`, params: [jobId] }),
  ]);
  if (!stageRows.records.length) {
    const existing = new Set(appStages.rows.map(row => displayStage(String(row.stage ?? 'Applied'))));
    const stages: { stageName: string; job: string; sortOrder: number; stageKind: string; requireScorecard: boolean; rejectionDelayHours: number }[] = [...defaultPipelineStages].map((stage, index) => ({ stageName: stage.name, job: jobId, sortOrder: index, stageKind: stage.kind, requireScorecard: stage.requireScorecard, rejectionDelayHours: stage.delayHours }));
    for (const legacy of existing) {
      if (!stages.some(stage => stage.stageName === legacy)) stages.push({ stageName: legacy, job: jobId, sortOrder: stages.length, stageKind: 'Standard', requireScorecard: false, rejectionDelayHours: 0 });
    }
    await zite.pipelineStages.bulkCreate({ records: stages });
  }
  if (!criteriaRows.records.length) {
    await zite.scorecardCriteria.bulkCreate({ records: defaultScorecardCriteria.map((item, index) => ({ criterionName: item.name, job: jobId, description: item.description, sortOrder: index, ratingScale: 5 })) });
  }
}

export function renderCandidateTokens(template: string, values: { firstName: string; jobTitle: string }) {
  const tokens: Record<string, string> = {
    candidate_first_name: values.firstName,
    job_title: values.jobTitle,
    company_name: 'TrueLearners',
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => tokens[key.toLowerCase()] ?? '');
}

export async function moveApplicationForAdmin(input: {
  applicationId: string;
  stage: string;
  adminEmail: string;
  message?: string;
  emailApplicant?: boolean;
  emailTemplateId?: string;
  sendDelayHours?: number;
}) {
  const application = await zite.applications.findOne({ id: input.applicationId });
  if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
  const jobId = linkedIds(application.job)[0];
  if (!jobId) throw new ZiteError('BAD_REQUEST', 'This application is not linked to a job.');
  await ensureJobPipelineSetup(jobId);
  const stages = await zite.pipelineStages.findAll({ filters: { job: jobId }, limit: 200 });
  const target = stages.records.find(row => row.stageName === input.stage);
  if (!target) throw new ZiteError('BAD_REQUEST', 'Choose a stage configured for this job.');
  const previousStage = displayStage(application.stage ?? 'Applied');
  await zite.applications.update({ id: application.id, record: { stage: input.stage, stageUpdatedAt: new Date().toISOString() } });
  const queuedEmails = await zite.scheduledCandidateEmails.findAll({ filters: { application: application.id, state: 'Pending' }, limit: 100 });
  await Promise.all(queuedEmails.records.map(row => zite.scheduledCandidateEmails.update({ id: row.id, record: { state: 'Cancelled' } })));
  const message = input.message?.trim() || (target.stageKind === 'Rejected' ? `Thank you for your interest in {{job_title}}. After careful consideration, we will not be moving forward with your application. We appreciate the time you invested and wish you the best.` : `Your application status was updated to ${input.stage}.`);
  await zite.applicationActivity.create({ record: { application: application.id, message, kind: 'Stage Change', visibleToApplicant: true, fromStage: previousStage, toStage: input.stage, authorEmail: input.adminEmail } });

  if (input.emailApplicant) {
    const applicant = await zite.applicants.findOne({ id: linkedIds(application.applicant)[0] });
    const job = await zite.jobs.findOne({ id: jobId });
    if (applicant?.email) {
      const template = input.emailTemplateId ? await zite.atsEmailTemplates.findOne({ id: input.emailTemplateId }) : undefined;
      if (input.emailTemplateId && (!template || template.active === false)) throw new ZiteError('BAD_REQUEST', 'That email template is not available.');
      const firstName = (applicant.fullName ?? '').trim().split(/\s+/)[0] ?? '';
      const fallbackSubject = `Application update: ${input.stage}`;
      const subject = renderCandidateTokens(template?.subject || fallbackSubject, { firstName, jobTitle: job?.title ?? 'TrueLearners opportunity' });
      const body = renderCandidateTokens(template?.body || message, { firstName, jobTitle: job?.title ?? 'TrueLearners opportunity' });
      const delayHours = Math.max(0, Math.min(168, input.sendDelayHours ?? 0));
      if (delayHours > 0) {
        const sendAt = new Date(Date.now() + delayHours * 60 * 60 * 1000).toISOString();
        await zite.scheduledCandidateEmails.create({ record: { emailName: `Application ${application.id} ${input.stage} email ${crypto.randomUUID()}`, application: application.id, recipientEmail: applicant.email, subject, body, sendAt, state: 'Pending', uniqueKey: crypto.randomUUID() } });
      } else {
        try { await sendTransactionalEmail({ to: applicant.email, subject, text: body, layout: 'plain', brevoOnly: true }); }
        catch (error) { console.error('Applicant status email failed', error); }
      }
    }
  }
  return { applicationId: application.id, previousStage, stage: input.stage };
}
