import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { buildCalendarInvite, getCalendarBooking } from '../../lib/scheduling.server';

export const Route = createFileRoute('/api/calendar-invite.ics')({
  staticData: { description: 'Downloads a booked interview as a calendar invite using its secure link token' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request }) => {
        const token = new URL(request.url).searchParams.get('token') ?? '';
        if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Not found', { status: 404 });
        const result = await getCalendarBooking(token);
        if (!result?.booking.startAt || !result.booking.endAt || !result.booking.zoomJoinUrl) return new Response('Not found', { status: 404 });
        const calendar = buildCalendarInvite({ jobTitle: result.jobTitle, startAt: result.booking.startAt, endAt: result.booking.endAt, joinUrl: result.booking.zoomJoinUrl, candidateName: result.candidateName });
        return new Response(calendar, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="truelearners-interview.ics"', 'Cache-Control': 'no-store' } });
      },
    },
  },
});
