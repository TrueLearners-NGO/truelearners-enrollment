import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireHiringAdmin } from '../lib/ats.server';
import { linkedIds } from '../lib/atsExtras.server';
import { bookInterviewSlot, getOpenInterviewRequest, makeAvailableInterviewSlots, newSecureToken, sendInterviewRequestEmail, hashSecureToken, zoomIntegrationReady } from '../lib/scheduling.server';

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const availabilitySchema = z.object({ id: z.string().optional(), weekday: z.enum(weekdays), startTime: z.string().regex(timePattern), endTime: z.string().regex(timePattern), active: z.boolean() });

export const getInterviewAdminConfig = publicFn({ method: 'POST', description: 'Loads the recruiter’s weekly interview availability and scheduling preferences' })
  .validator(z.object({ accessToken: z.string().min(1) }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    let settings = await zite.interviewSchedulingSettings.findOne({ filters: { recruiterEmail: admin.email } });
    if (!settings) settings = await zite.interviewSchedulingSettings.create({ record: { recruiterEmail: admin.email, timezone: 'America/Los_Angeles', defaultDurationMinutes: 30, bookAheadDays: 21, minimumNoticeHours: 24 } });
    const rows = await zite.interviewAvailability.findAll({ filters: { recruiterEmail: admin.email }, sort: [{ field: 'weekday', direction: 'asc' }], limit: 200 });
    return { settings: { timezone: settings.timezone ?? 'America/Los_Angeles', durationMinutes: settings.defaultDurationMinutes ?? 30, bookAheadDays: settings.bookAheadDays ?? 21, minimumNoticeHours: settings.minimumNoticeHours ?? 24 }, availability: rows.records.map(row => ({ id: row.id, weekday: row.weekday ?? 'Monday', startTime: row.startTime ?? '09:00', endTime: row.endTime ?? '17:00', active: row.active !== false })) };
  });

export const saveInterviewAdminConfig = publicFn({ method: 'POST', description: 'Saves weekly interview hours and the recruiter’s booking defaults' })
  .validator(z.object({ accessToken: z.string().min(1), timezone: z.string().trim().min(1).max(100), durationMinutes: z.number().int().min(15).max(180), bookAheadDays: z.number().int().min(1).max(60), minimumNoticeHours: z.number().int().min(0).max(720), availability: z.array(availabilitySchema).max(100) }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    try { new Intl.DateTimeFormat('en-US', { timeZone: data.timezone }); } catch { throw new ZiteError('BAD_REQUEST', 'Enter a valid timezone, such as America/Los_Angeles.'); }
    for (const rule of data.availability) if (rule.startTime >= rule.endTime) throw new ZiteError('BAD_REQUEST', 'Each availability window must end after it starts.');
    const dayTimes = new Map<string, [string, string][]>();
    for (const rule of data.availability.filter(item => item.active)) dayTimes.set(rule.weekday, [...(dayTimes.get(rule.weekday) ?? []), [rule.startTime, rule.endTime]]);
    for (const windows of dayTimes.values()) {
      windows.sort((a, b) => a[0].localeCompare(b[0]));
      if (windows.some((window, index) => index > 0 && window[0] < windows[index - 1][1])) throw new ZiteError('BAD_REQUEST', 'Availability windows on the same day cannot overlap.');
    }
    const current = await zite.interviewSchedulingSettings.findOne({ filters: { recruiterEmail: admin.email } });
    const settings = { recruiterEmail: admin.email, timezone: data.timezone, defaultDurationMinutes: data.durationMinutes, bookAheadDays: data.bookAheadDays, minimumNoticeHours: data.minimumNoticeHours };
    if (current) await zite.interviewSchedulingSettings.update({ id: current.id, record: settings });
    else await zite.interviewSchedulingSettings.create({ record: settings });
    const existing = await zite.interviewAvailability.findAll({ filters: { recruiterEmail: admin.email }, limit: 200 });
    const ids = new Set(existing.records.map(row => row.id));
    for (const rule of data.availability) {
      const record = { availabilityLabel: `${admin.email} ${rule.weekday} ${rule.startTime}-${rule.endTime}`, recruiterEmail: admin.email, weekday: rule.weekday, startTime: rule.startTime, endTime: rule.endTime, active: rule.active };
      if (rule.id && ids.has(rule.id)) await zite.interviewAvailability.update({ id: rule.id, record });
      else await zite.interviewAvailability.create({ record });
    }
    for (const row of existing.records) if (!data.availability.some(rule => rule.id === row.id)) await zite.interviewAvailability.delete({ id: row.id });
    return { saved: true };
  });

export const createInterviewBookingRequest = publicFn({ method: 'POST', description: 'Emails a candidate a one-time link to choose an interview time' })
  .validator(z.object({ accessToken: z.string().min(1), applicationId: z.string() }))
  .handler(async ({ data }) => {
    const admin = await requireHiringAdmin(data.accessToken);
    if (!await zoomIntegrationReady()) throw new ZiteError('BAD_REQUEST', 'Zoom is not configured. Add the Zoom Server-to-Server OAuth credentials in app secrets.');
    const application = await zite.applications.findOne({ id: data.applicationId });
    if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
    const settings = await zite.interviewSchedulingSettings.findOne({ filters: { recruiterEmail: admin.email } });
    const availability = await zite.interviewAvailability.findAll({ filters: { recruiterEmail: admin.email, active: true }, limit: 200 });
    if (!availability.records.length) throw new ZiteError('BAD_REQUEST', 'Set at least one weekly availability window in Scheduling before inviting a candidate.');
    const timezone = settings?.timezone ?? 'America/Los_Angeles';
    const token = newSecureToken();
    const expiresAt = new Date(Date.now() + 14 * 86400000).toISOString();
    const request = await zite.interviewRequests.create({ record: { requestLabel: `Interview request ${data.applicationId} ${new Date().toISOString()}`, application: data.applicationId, recruiterEmail: admin.email, tokenHash: await hashSecureToken(token), timezone, durationMinutes: settings?.defaultDurationMinutes ?? 30, expiresAt, status: 'Open' } });
    try { await sendInterviewRequestEmail({ applicationId: data.applicationId, adminEmail: admin.email, token, timezone, duration: settings?.defaultDurationMinutes ?? 30, expiresAt }); }
    catch (error) { await zite.interviewRequests.delete({ id: request.id }).catch(() => {}); throw error; }
    return { sent: true };
  });

export const getCandidateInterviewSlots = publicFn({ method: 'GET', description: 'Shows available interview times on a recruiter-issued booking link' })
  .validator(z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }))
  .handler(async ({ data }) => {
    const request = await getOpenInterviewRequest(data.token);
    const application = await zite.applications.findOne({ filters: { id: linkedIds(request.application)[0] } });
    const job = application ? await zite.jobs.findOne({ filters: { id: linkedIds(application.job)[0] } }) : undefined;
    return { jobTitle: job?.title ?? 'TrueLearners opportunity', timezone: request.timezone ?? 'America/Los_Angeles', durationMinutes: Number(request.durationMinutes ?? 30), expiresAt: request.expiresAt ?? '', slots: await makeAvailableInterviewSlots(request) };
  });

export const bookCandidateInterview = publicFn({ method: 'POST', description: 'Books a selected interview time and creates its Zoom meeting' })
  .validator(z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), startAt: z.string().datetime() }))
  .handler(async ({ data }) => bookInterviewSlot(data));
