import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { sendTransactionalEmail } from './email.server';
import { linkedIds, renderCandidateTokens } from './atsExtras.server';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const hashSecureToken = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
};
export const newSecureToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const timeToMinutes = (value: string) => { const [hour, minute] = value.split(':').map(Number); return hour * 60 + minute; };
const localDateParts = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return { year: Number(parts.find(part => part.type === 'year')?.value), month: Number(parts.find(part => part.type === 'month')?.value), day: Number(parts.find(part => part.type === 'day')?.value) };
};
const localTimeToUtc = (year: number, month: number, day: number, minutes: number, timezone: string) => {
  const target = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess));
    const read = (key: string) => Number(parts.find(part => part.type === key)?.value ?? 0);
    const seen = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'));
    guess += target - seen;
  }
  return new Date(guess);
};
const formatSlot = (date: Date, timezone: string) => new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);

export async function getOpenInterviewRequest(token: string) {
  const request = await zite.interviewRequests.findOne({ filters: { tokenHash: await hashSecureToken(token) } });
  if (!request || request.status !== 'Open' || !request.recruiterEmail || !request.expiresAt || Date.parse(request.expiresAt) <= Date.now()) throw new ZiteError('NOT_FOUND', 'This interview scheduling link has expired or was already used.');
  return request;
}

export async function makeAvailableInterviewSlots(request: { recruiterEmail?: string; timezone?: string; durationMinutes?: number }) {
  const timezone = request.timezone || 'America/Los_Angeles';
  const duration = Math.max(15, Math.min(180, Number(request.durationMinutes ?? 30)));
  const settings = request.recruiterEmail ? await zite.interviewSchedulingSettings.findOne({ filters: { recruiterEmail: request.recruiterEmail } }) : undefined;
  const daysAhead = Math.max(1, Math.min(60, Number(settings?.bookAheadDays ?? 21)));
  const minimumStart = Date.now() + Math.max(0, Number(settings?.minimumNoticeHours ?? 24)) * 60 * 60 * 1000;
  const availability = await zite.interviewAvailability.findAll({ filters: { recruiterEmail: request.recruiterEmail, active: true }, limit: 200 });
  if (!availability.records.length) return [];
  const now = new Date();
  const startParts = localDateParts(now, timezone);
  const conflicts = await zite.sql({ query: `SELECT "startAt", "endAt" FROM "Interview Bookings" WHERE "status" = 'Scheduled' AND "startAt" < $2 AND "endAt" > $1`, params: [new Date(minimumStart).toISOString(), new Date(Date.now() + daysAhead * 86400000).toISOString()] });
  const booked = conflicts.rows.map(row => ({ start: Date.parse(String(row.startAt)), end: Date.parse(String(row.endAt)) }));
  const slots: { startAt: string; label: string }[] = [];
  for (let offset = 0; offset <= daysAhead; offset++) {
    const localDay = new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day + offset));
    const year = localDay.getUTCFullYear(); const month = localDay.getUTCMonth() + 1; const day = localDay.getUTCDate();
    const weekday = dayNames[localDay.getUTCDay()];
    for (const rule of availability.records.filter(row => row.weekday === weekday)) {
      const open = timeToMinutes(rule.startTime ?? '09:00'); const close = timeToMinutes(rule.endTime ?? '17:00');
      for (let minute = open; minute + duration <= close; minute += 30) {
        const start = localTimeToUtc(year, month, day, minute, timezone);
        const end = new Date(start.getTime() + duration * 60000);
        const startMs = start.getTime(); const endMs = end.getTime();
        if (startMs < minimumStart || booked.some(item => startMs < item.end && endMs > item.start)) continue;
        const startAt = start.toISOString();
        if (!slots.some(item => item.startAt === startAt)) slots.push({ startAt, label: formatSlot(start, timezone) });
      }
    }
  }
  return slots.sort((a, b) => a.startAt.localeCompare(b.startAt));
}

async function zoomMeeting(input: { topic: string; startAt: string; duration: number; timezone: string; candidateName: string }) {
  const basic = btoa(`${process.env.ZITE_ZOOM_CLIENT_ID}:${process.env.ZITE_ZOOM_CLIENT_SECRET}`);
  const tokenResponse = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(process.env.ZITE_ZOOM_ACCOUNT_ID)}`, { method: 'POST', headers: { Authorization: `Basic ${basic}` } });
  if (!tokenResponse.ok) throw new Error(`Zoom token request failed (${tokenResponse.status}).`);
  const auth = await tokenResponse.json() as { access_token: string };
  const response = await fetch('https://api.zoom.us/v2/users/me/meetings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: input.topic, type: 2, start_time: input.startAt, duration: input.duration, timezone: input.timezone, agenda: `Interview with ${input.candidateName}`, settings: { join_before_host: false, waiting_room: true, host_video: true, participant_video: true } }),
  });
  if (!response.ok) throw new Error(`Zoom meeting creation failed (${response.status}): ${await response.text()}`);
  return await response.json() as { id: number; join_url: string; start_url?: string };
}

const calendarStamp = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const icsEscape = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
export function buildCalendarInvite(input: { jobTitle: string; startAt: string; endAt: string; joinUrl: string; candidateName: string }) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TrueLearners//Interview//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${crypto.randomUUID()}@truelearners.org`, `DTSTAMP:${calendarStamp(new Date().toISOString())}`, `DTSTART:${calendarStamp(input.startAt)}`, `DTEND:${calendarStamp(input.endAt)}`, `SUMMARY:${icsEscape(`TrueLearners interview: ${input.jobTitle}`)}`, `DESCRIPTION:${icsEscape(`Interview with ${input.candidateName}. Join Zoom: ${input.joinUrl}`)}`, `LOCATION:${icsEscape(input.joinUrl)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

export async function getCalendarBooking(token: string) {
  const booking = await zite.interviewBookings.findOne({ filters: { calendarTokenHash: await hashSecureToken(token), status: 'Scheduled' } });
  if (!booking) return null;
  const application = await zite.applications.findOne({ filters: { id: linkedIds(booking.application)[0] } });
  if (!application) return null;
  const [job, applicant] = await Promise.all([
    zite.jobs.findOne({ filters: { id: linkedIds(application.job)[0] } }),
    zite.applicants.findOne({ filters: { id: linkedIds(application.applicant)[0] } }),
  ]);
  return { booking, jobTitle: job?.title ?? 'TrueLearners interview', candidateName: applicant?.fullName ?? 'Candidate' };
}

export function calendarLinks(input: { title: string; startAt: string; endAt: string; joinUrl: string; timezone: string; icsUrl: string }) {
  const title = encodeURIComponent(`TrueLearners interview: ${input.title}`);
  const details = encodeURIComponent(`Join Zoom: ${input.joinUrl}`);
  const location = encodeURIComponent(input.joinUrl);
  const dates = `${calendarStamp(input.startAt).replace(/Z$/, 'Z')}/${calendarStamp(input.endAt).replace(/Z$/, 'Z')}`;
  const start = encodeURIComponent(input.startAt);
  const end = encodeURIComponent(input.endAt);
  return {
    ics: input.icsUrl,
    google: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${dates}&details=${details}&location=${location}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=${title}&startdt=${start}&enddt=${end}&body=${details}&location=${location}`,
  };
}

export async function bookInterviewSlot(input: { token: string; startAt: string }) {
  const request = await getOpenInterviewRequest(input.token);
  const slots = await makeAvailableInterviewSlots(request);
  const slot = slots.find(item => item.startAt === input.startAt);
  if (!slot) throw new ZiteError('CONFLICT', 'That time is no longer available. Choose another open time.');
  const applicationId = linkedIds(request.application)[0];
  const application = applicationId ? await zite.applications.findOne({ id: applicationId }) : undefined;
  if (!application) throw new ZiteError('NOT_FOUND', 'The application for this interview could not be found.');
  const [applicant, job] = await Promise.all([
    zite.applicants.findOne({ id: linkedIds(application.applicant)[0] }),
    zite.jobs.findOne({ id: linkedIds(application.job)[0] }),
  ]);
  if (!applicant?.email) throw new ZiteError('BAD_REQUEST', 'The applicant does not have an email address on file.');
  const duration = Number(request.durationMinutes ?? 30);
  const startAt = new Date(input.startAt).toISOString();
  const endAt = new Date(Date.parse(startAt) + duration * 60000).toISOString();
  let booking: Awaited<ReturnType<typeof zite.interviewBookings.create>> | undefined;
  let meeting: { id: number; join_url: string; start_url?: string };
  let calendarToken = '';
  try {
    await zite.interviewRequests.update({ id: request.id, record: { status: 'Booked' } });
    booking = await zite.interviewBookings.create({ record: { bookingLabel: `${job?.title ?? 'Interview'} — ${applicant.fullName ?? applicant.email}`, request: request.id, application: application.id, startAt, endAt, timezone: request.timezone ?? 'America/Los_Angeles', zoomMeetingId: '', zoomJoinUrl: '', calendarTokenHash: '', interviewerEmail: request.recruiterEmail ?? '', status: 'Scheduled' } });
    meeting = await zoomMeeting({ topic: `TrueLearners interview — ${job?.title ?? 'Opportunity'}`, startAt, duration, timezone: request.timezone ?? 'America/Los_Angeles', candidateName: applicant.fullName ?? 'Candidate' });
    calendarToken = newSecureToken();
    await zite.interviewBookings.update({ id: booking.id, record: { zoomMeetingId: String(meeting.id), zoomJoinUrl: meeting.join_url, calendarTokenHash: await hashSecureToken(calendarToken) } });
  } catch (error) {
    if (booking) await zite.interviewBookings.update({ id: booking.id, record: { status: 'Cancelled' } }).catch(() => {});
    await zite.interviewRequests.update({ id: request.id, record: { status: 'Open' } }).catch(() => {});
    if (error instanceof ZiteError) throw error;
    console.error('Could not complete the Zoom interview booking.', error);
    throw new ZiteError('BAD_REQUEST', 'We could not create the Zoom meeting right now. Please try again or contact the recruiter.');
  }
  const appUrl = process.env.ZITE_APP_URL;
  const icsUrl = `${appUrl}/api/calendar-invite.ics?token=${encodeURIComponent(calendarToken)}`;
  const links = calendarLinks({ title: job?.title ?? 'Opportunity', startAt, endAt, joinUrl: meeting.join_url, timezone: request.timezone ?? 'America/Los_Angeles', icsUrl });
  const timeLabel = formatSlot(new Date(startAt), request.timezone ?? 'America/Los_Angeles');
  const subject = `Interview scheduled: ${job?.title ?? 'TrueLearners opportunity'}`;
  const text = `Your interview is scheduled for ${timeLabel}. Join the Zoom meeting: ${meeting.join_url}\nAdd to calendar: .ics ${links.ics} | Google ${links.google} | Outlook ${links.outlook}`;
  const html = `<p>Your interview is scheduled for <strong>${timeLabel}</strong>.</p><p><a href="${meeting.join_url}">Join the Zoom meeting</a></p><p><a href="${links.ics}">Download .ics</a> · <a href="${links.google}">Add to Google Calendar</a> · <a href="${links.outlook}">Add to Outlook</a></p>`;
  let emailSent = true;
  try { await sendTransactionalEmail({ to: [applicant.email, request.recruiterEmail ?? 'admin@truelearners.org'], subject, text, html, layout: 'plain', brevoOnly: true }); }
  catch (error) { emailSent = false; console.error('Interview is booked, but Brevo could not send the confirmation.', error); }
  return { startAt, endAt, timezone: request.timezone ?? 'America/Los_Angeles', joinUrl: meeting.join_url, title: job?.title ?? 'Opportunity', calendar: links, emailSent };
}

export async function sendInterviewRequestEmail(input: { applicationId: string; adminEmail: string; token: string; timezone: string; duration: number; expiresAt: string }) {
  const application = await zite.applications.findOne({ id: input.applicationId });
  if (!application) throw new ZiteError('NOT_FOUND', 'Application not found.');
  const [applicant, job, templates] = await Promise.all([
    zite.applicants.findOne({ id: linkedIds(application.applicant)[0] }),
    zite.jobs.findOne({ id: linkedIds(application.job)[0] }),
    zite.atsEmailTemplates.findAll({ filters: { category: 'Interview Request', active: true }, limit: 20 }),
  ]);
  if (!applicant?.email) throw new ZiteError('BAD_REQUEST', 'The applicant does not have an email address on file.');
  const url = `${process.env.ZITE_APP_URL}/book-interview/${input.token}`;
  const template = templates.records[0];
  const subject = renderCandidateTokens(template?.subject || `Choose an interview time for ${job?.title ?? 'your application'}`, { firstName: (applicant.fullName ?? '').split(/\s+/)[0] ?? '', jobTitle: job?.title ?? 'TrueLearners opportunity' });
  const body = renderCandidateTokens(template?.body || 'The hiring team would like to meet with you. Choose an available interview time using this secure link.', { firstName: (applicant.fullName ?? '').split(/\s+/)[0] ?? '', jobTitle: job?.title ?? 'TrueLearners opportunity' }).replace(/\{\{\s*booking_link\s*\}\}/gi, url);
  const text = `${body}\n\nChoose a time: ${url}\nThis link expires ${new Date(input.expiresAt).toLocaleDateString('en-US', { timeZone: 'UTC' })}.`;
  const html = `<p>${body.replace(/\n/g, '<br>')}</p><p><a href="${url}" style="display:inline-block;padding:12px 20px;background:#3697FD;color:#fff;text-decoration:none;border-radius:8px">Choose an interview time</a></p><p>This one-time link expires ${new Date(input.expiresAt).toLocaleDateString('en-US', { timeZone: 'UTC' })}.</p>`;
  await sendTransactionalEmail({ to: applicant.email, subject, text, html, layout: 'plain', brevoOnly: true });
  return { email: applicant.email, jobTitle: job?.title ?? 'Opportunity' };
}

export async function zoomIntegrationReady() {
  return Boolean(process.env.ZITE_ZOOM_ACCOUNT_ID && process.env.ZITE_ZOOM_CLIENT_ID && process.env.ZITE_ZOOM_CLIENT_SECRET);
}
