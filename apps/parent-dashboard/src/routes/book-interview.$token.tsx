import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { CalendarClock, CheckCircle2, LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { BrandLockup } from '../components/BrandLockup';
import { bookCandidateInterview, getCandidateInterviewSlots } from '../functions/interview.functions';

export const Route = createFileRoute('/book-interview/$token')({
  head: () => ({ meta: [{ title: 'Choose an interview time | TrueLearners' }] }),
  loader: ({ params }) => getCandidateInterviewSlots({ data: { token: params.token } }),
  component: BookingPage,
});

type BookingResult = { startAt: string; endAt: string; timezone: string; joinUrl: string; title: string; emailSent: boolean; calendar: { ics: string; google: string; outlook: string } };
function BookingPage() {
  const details = Route.useLoaderData();
  const { token } = Route.useParams();
  const [selected, setSelected] = useState('');
  const [result, setResult] = useState<BookingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const book = async () => {
    if (!selected) return toast.error('Choose an available time first.');
    setBusy(true);
    try { setResult(await bookCandidateInterview({ data: { token, startAt: selected } })); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'That time could not be booked. Please try another.'); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-muted/30 px-4 py-8 sm:py-14"><div className="mx-auto max-w-2xl"><header className="mb-7"><Link to="/" aria-label="TrueLearners Opportunities home"><BrandLockup/></Link></header><section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-8"><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><CalendarClock className="h-5 w-5"/></span><div><p className="text-xs font-bold uppercase tracking-widest text-primary">Interview scheduling</p><h1 className="mt-1 text-2xl font-bold">{result ? 'You’re scheduled' : 'Choose a time to meet'}</h1><p className="mt-1 text-sm text-muted-foreground">{details.jobTitle} · {details.durationMinutes} minutes · {details.timezone}</p></div></div>
      {result ? <div className="mt-7 space-y-4"><div className="flex gap-3 rounded-2xl bg-primary/5 p-4"><CheckCircle2 className="mt-0.5 h-5 w-5 text-primary"/><div><p className="font-semibold">Your interview is confirmed</p><p className="mt-1 text-sm text-muted-foreground">{new Intl.DateTimeFormat('en-US', { timeZone: result.timezone, dateStyle: 'full', timeStyle: 'short', timeZoneName: 'short' }).format(new Date(result.startAt))}. {result.emailSent ? 'A confirmation was emailed to you and the hiring team.' : 'Your time is booked, but the confirmation email could not be sent. Please use these details and contact the recruiter.'}</p></div></div><a href={result.joinUrl} target="_blank" rel="noreferrer" className="block rounded-xl bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground">Join the Zoom meeting</a><div className="grid gap-2 sm:grid-cols-3"><a href={result.calendar.ics} className="rounded-xl border px-3 py-3 text-center text-sm font-medium">Download .ics</a><a href={result.calendar.google} target="_blank" rel="noreferrer" className="rounded-xl border px-3 py-3 text-center text-sm font-medium">Add to Google Calendar</a><a href={result.calendar.outlook} target="_blank" rel="noreferrer" className="rounded-xl border px-3 py-3 text-center text-sm font-medium">Add to Outlook</a></div></div> : <><p className="mt-6 text-sm text-muted-foreground">Select an open time. Times are shown in <strong>{details.timezone}</strong>; the invitation will include your Zoom link and calendar options.</p>{details.slots.length ? <div className="mt-5 grid gap-2 sm:grid-cols-2">{details.slots.map(slot => <button key={slot.startAt} type="button" aria-pressed={selected === slot.startAt} onClick={() => setSelected(slot.startAt)} className={`rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${selected === slot.startAt ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary' : 'bg-background hover:border-primary/50'}`}>{slot.label}</button>)}</div> : <div className="mt-5 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">There are no open times right now. Please contact the recruiter for another option.</div>}<Button onClick={() => void book()} disabled={!selected || busy || !details.slots.length} className="mt-5 w-full">{busy && <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>}{busy ? 'Booking…' : 'Confirm interview time'}</Button><p className="mt-3 text-center text-xs text-muted-foreground">This booking link is personal and can be used once. It expires {new Date(details.expiresAt).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })}.</p></>}
      <p className="mt-7 border-t pt-5 text-xs text-muted-foreground">If you need help, reply to the scheduling email from the TrueLearners hiring team.</p></section></div></main>;
}
