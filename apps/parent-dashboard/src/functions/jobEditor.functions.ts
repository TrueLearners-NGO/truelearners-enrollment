import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireHiringAdmin } from '../lib/ats.server';

const questionType = z.enum(['Short Answer', 'Long Answer', 'Single Choice', 'Multiple Choice', 'Yes/No', 'Number', 'Date', 'Link', 'File Upload', 'Weekly Availability']);
export const getJobEditor = publicFn({ method: 'POST', description: 'Loads a job posting and its editable application questions' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const job = await zite.jobs.findOne({ id: data.jobId });
    if (!job) throw new ZiteError('NOT_FOUND', 'Job not found.');
    const { records } = await zite.applicationQuestions.findAll({ filters: { job: job.id }, sort: [{ field: 'sortOrder', direction: 'asc' }], limit: 100 });
    return { job: { id: job.id, title: job.title ?? '', jobType: job.jobType ?? 'Volunteer', team: job.team ?? '', location: job.location ?? '', commitment: job.commitment ?? '', summary: job.summary ?? '', description: job.description ?? '', openings: job.openings ?? 0, closesOn: job.closesOn ?? '', status: job.status ?? 'Draft' }, questions: records.map(row => ({ id: row.id, label: row.label ?? '', type: row.questionType ?? 'Short Answer', options: row.options ?? '', helpText: row.helpText ?? '', required: Boolean(row.required), sortOrder: Number(row.sortOrder ?? 0) })) };
  });

export const saveApplicationQuestion = publicFn({ method: 'POST', description: 'Creates or updates a job application question' })
  .validator(z.object({ accessToken: z.string().min(1), jobId: z.string(), id: z.string().optional(), label: z.string().trim().min(2).max(240), type: questionType, options: z.string().max(2000), helpText: z.string().max(2000), required: z.boolean(), sortOrder: z.number().int().min(0).max(1000) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    if (!await zite.jobs.findOne({ id: data.jobId })) throw new ZiteError('NOT_FOUND', 'Job not found.');
    const record = { label: data.label, job: data.jobId, questionType: data.type, options: data.options, helpText: data.helpText, required: data.required, sortOrder: data.sortOrder };
    if (data.id) { await zite.applicationQuestions.update({ id: data.id, record }); return { id: data.id }; }
    const created = await zite.applicationQuestions.create({ record });
    return { id: created.id };
  });

export const removeApplicationQuestion = publicFn({ method: 'POST', description: 'Removes an application question from a job form' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string() }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const question = await zite.applicationQuestions.findOne({ id: data.id });
    if (!question) throw new ZiteError('NOT_FOUND', 'Question not found.');
    await zite.applicationQuestions.delete({ id: question.id });
  });

export const updateJobDetails = publicFn({ method: 'POST', description: 'Saves the complete job editor form' })
  .validator(z.object({ accessToken: z.string().min(1), id: z.string(), title: z.string().trim().min(3).max(160), jobType: z.enum(['Volunteer', 'Paid', 'Internship']), team: z.string().trim().min(1).max(100), location: z.string().trim().max(120), commitment: z.string().trim().max(120), summary: z.string().trim().max(500), description: z.string().max(12000), openings: z.number().int().min(0).max(999), closesOn: z.string().nullable(), status: z.enum(['Draft', 'Published', 'Closed']) }))
  .handler(async ({ data }) => {
    await requireHiringAdmin(data.accessToken);
    const current = await zite.jobs.findOne({ id: data.id });
    if (!current) throw new ZiteError('NOT_FOUND', 'Job not found.');
    await zite.jobs.update({ id: data.id, record: { title: data.title, jobType: data.jobType, team: data.team, location: data.location, commitment: data.commitment, summary: data.summary, description: data.description, openings: data.openings, closesOn: data.closesOn, status: data.status, ...(data.status === 'Published' && current.status !== 'Published' ? { publishedAt: new Date().toISOString() } : {}) } });
  });
