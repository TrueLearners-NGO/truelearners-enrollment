import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, CheckCircle2, ExternalLink, LoaderCircle, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { getPublishedJob, submitJobApplication } from '../functions/jobs.functions';
import { ApplicantSignIn } from '../components/ApplicantSignIn';
import { useApplicantAuth } from '../hooks/useApplicantAuth';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { Checkbox } from '@project/components/ui/checkbox';
import { useUpload } from 'zitejs/upload';
import { BrandLockup } from '../components/BrandLockup';
import { getReferralAttribution } from '../lib/referral';

export const Route = createFileRoute('/jobs/$id')({
  head: () => ({ meta: [{ title: 'Opportunity | TrueLearners' }] }),
  loader: async ({ params }) => { const job = await getPublishedJob({ data: { id: params.id } }); if (!job) throw notFound(); return job; },
  component: JobDetail,
});

type WeeklyAnswer = { days: string[]; slots: Record<string, string[]> };
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const times = ['4:00', '4:30', '5:00', '5:30', '6:00', '6:30', '7:00'];
function JobDetail() {
  const job = Route.useLoaderData()!;
  const auth = useApplicantAuth();
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const { upload, isUploading } = useUpload();
  const setAnswer = (id: string, value: unknown) => setAnswers(current => ({ ...current, [id]: value }));
  const apply = async () => {
    const missing = job.questions.find(question => question.required && (answers[question.id] == null || answers[question.id] === '' || (Array.isArray(answers[question.id]) && !(answers[question.id] as unknown[]).length)));
    if (missing) { toast.error(`Please complete: ${missing.label}`); document.getElementById(`q-${missing.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    setBusy(true);
    try { const result = await submitJobApplication({ data: { jobId: job.id, sessionToken: auth.sessionToken, answers, ...getReferralAttribution() } }); setSubmitted(true); toast.success(result.alreadyApplied ? 'You already applied. Your existing application is in My applications.' : 'Your application was received.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'We could not submit your application.'); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-background"><header className="border-b bg-card"><div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8"><Link to="/" aria-label="TrueLearners Opportunities home"><BrandLockup compact/></Link><nav className="flex items-center gap-3">{auth.identity?.provider === 'clerk' && <a href="https://accounts.truelearners.org/user" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"><ExternalLink className="h-3.5 w-3.5"/>Manage account</a>}<Link to="/my-applications" className="text-sm font-medium hover:text-primary">My applications</Link></nav></div></header>
    <div className="mx-auto grid max-w-7xl gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:py-12"><section><Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4"/>All opportunities</Link><div className="mt-5 flex flex-wrap gap-2"><span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">{job.jobType}</span><span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{job.team}</span></div><h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-5xl">{job.title}</h1><p className="mt-4 max-w-3xl text-lg leading-8 text-muted-foreground">{job.summary}</p><article className="prose prose-slate mt-8 max-w-none whitespace-pre-wrap text-foreground">{job.description}</article>
      <section className="mt-10 rounded-3xl border bg-card p-5 shadow-sm sm:p-8"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Your next step</p><h2 className="mt-2 text-2xl font-bold">Apply for this opportunity</h2><p className="mt-1 text-sm text-muted-foreground">Sign in with your TrueLearners account; your name and verified email are attached automatically.</p></div><div className="hidden h-12 w-12 place-items-center rounded-2xl bg-accent/30 text-secondary sm:grid"><ArrowUpRight className="h-5 w-5"/></div></div>
        {!auth.identity ? <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-dashed p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">Ready to get started?</p><p className="text-sm text-muted-foreground">Sign in first. Your answers will remain on this page.</p></div><ApplicantSignIn onSuccess={auth.accept}/></div> : submitted ? <div className="mt-6 flex items-start gap-3 rounded-2xl bg-primary/5 p-5"><CheckCircle2 className="mt-0.5 h-5 w-5 text-primary"/><div><p className="font-semibold">Application received</p><p className="text-sm text-muted-foreground">We sent a confirmation to {auth.identity.email}.</p><Link to="/my-applications" className="mt-3 inline-block text-sm font-semibold text-primary underline">Track your application</Link></div></div> : <div className="mt-6 space-y-6"><div className="flex items-center gap-3 rounded-xl bg-muted/60 px-4 py-3 text-sm">{auth.identity.profileImageUrl && <img src={auth.identity.profileImageUrl} alt="" className="h-9 w-9 rounded-full object-cover"/>}<span>Signed in as <strong>{auth.identity.name}</strong> · {auth.identity.email}</span></div>{job.questions.map(question => <div key={question.id} id={`q-${question.id}`} className="space-y-2"><label className="block text-sm font-semibold">{question.label}{question.required && <span className="text-destructive"> *</span>}</label>{question.helpText && <p className="text-xs leading-5 text-muted-foreground">{question.helpText}</p>}<QuestionInput question={question} value={answers[question.id]} onChange={value => setAnswer(question.id, value)} onUpload={async file => { try { const result = await upload(file); setAnswer(question.id, { url: result.url, filename: file.name }); toast.success(`${file.name} uploaded`); } catch { toast.error('File upload failed. Please try again.'); } }}/>{question.type === 'Weekly Availability' && <Availability allowedDays={question.options.length ? question.options : days} value={(answers[question.id] as WeeklyAnswer) ?? { days: [], slots: {} }} onChange={value => setAnswer(question.id, value)}/>}</div>)}<Button onClick={apply} disabled={busy || isUploading} className="w-full rounded-full py-6 text-base sm:w-auto sm:px-8">{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Submitting…</> : isUploading ? 'Uploading file…' : 'Submit application'}</Button></div>}
      </section></section>
      <aside className="h-fit rounded-2xl border bg-card p-5 lg:sticky lg:top-8"><h2 className="font-bold">At a glance</h2><div className="mt-4 space-y-4 text-sm"><p className="flex gap-3"><MapPin className="h-4 w-4 text-primary"/>{job.location}</p><p className="flex gap-3"><CalendarDays className="h-4 w-4 text-primary"/>{job.commitment || 'Flexible commitment'}</p><p className="flex gap-3"><CheckCircle2 className="h-4 w-4 text-primary"/>{job.openings ? `${job.openings} opening${job.openings === 1 ? '' : 's'}` : 'Open until filled'}</p>{job.closesOn && <p className="border-t pt-4 text-muted-foreground">Applications close {new Date(job.closesOn).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })}</p>}</div><div className="mt-5 rounded-xl bg-accent/20 p-4 text-sm"><p className="font-semibold">Need another time?</p><p className="mt-1 text-muted-foreground">For availability outside the listed hours, email <a className="font-semibold text-primary underline" href="mailto:admin@truelearners.org">admin@truelearners.org</a>.</p></div></aside>
    </div></main>;
}

function QuestionInput({ question, value, onChange, onUpload }: { question: { id: string; type: string; options: string[] }; value: unknown; onChange: (value: unknown) => void; onUpload: (file: File) => void }) {
  if (question.type === 'Weekly Availability') return null;
  if (question.type === 'Long Answer') return <Textarea rows={4} value={String(value ?? '')} onChange={event => onChange(event.target.value)}/>;
  if (question.type === 'Single Choice') return <div className="flex flex-wrap gap-2">{question.options.map(option => <button key={option} type="button" onClick={() => onChange(option)} className={`rounded-full border px-4 py-2 text-sm ${(value === option ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}`}>{option}</button>)}</div>;
  if (question.type === 'Multiple Choice') return <div className="space-y-2">{question.options.map(option => { const selected = (value as string[] | undefined) ?? []; return <label key={option} className="flex items-center gap-2 text-sm"><Checkbox checked={selected.includes(option)} onCheckedChange={checked => onChange(checked ? [...selected, option] : selected.filter(item => item !== option))}/>{option}</label>; })}</div>;
  if (question.type === 'Yes/No') return <div className="flex gap-2">{['Yes', 'No'].map(option => <button key={option} type="button" onClick={() => onChange(option)} className={`rounded-full border px-4 py-2 text-sm ${value === option ? 'border-primary bg-primary text-primary-foreground' : ''}`}>{option}</button>)}</div>;
  if (question.type === 'File Upload') return <div><Input type="file" onChange={event => { const file = event.target.files?.[0]; if (file) onUpload(file); }}/>{Boolean(value && typeof value === 'object') && <p className="mt-1 text-xs text-primary">{String((value as { filename?: string }).filename ?? 'File uploaded')}</p>}</div>;
  return <Input type={question.type === 'Number' ? 'number' : question.type === 'Date' ? 'date' : question.type === 'Link' ? 'url' : 'text'} value={String(value ?? '')} onChange={event => onChange(question.type === 'Number' ? Number(event.target.value) : event.target.value)} />;
}

function Availability({ value, onChange, allowedDays }: { value: WeeklyAnswer; onChange: (value: WeeklyAnswer) => void; allowedDays: string[] }) {
  const visibleDays = days.filter(day => allowedDays.includes(day));
  const toggleDay = (day: string) => { const days = value.days.includes(day) ? value.days.filter(item => item !== day) : [...value.days, day]; const slots = { ...value.slots }; if (!days.includes(day)) delete slots[day]; onChange({ days, slots }); };
  const toggleSlot = (day: string, time: string) => { const slots = { ...value.slots }; const current = new Set(slots[day] ?? []); current.has(time) ? current.delete(time) : current.add(time); slots[day] = [...current]; onChange({ ...value, slots }); };
  return <div className="space-y-3 rounded-xl border bg-background p-3"><div className="flex flex-wrap gap-2">{visibleDays.map(day => <button type="button" key={day} aria-pressed={value.days.includes(day)} onClick={() => toggleDay(day)} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${value.days.includes(day) ? 'border-primary bg-primary text-primary-foreground' : ''}`}>{day.slice(0, 3)}</button>)}</div>{value.days.map(day => <div key={day} className="rounded-lg bg-muted/50 p-3"><div className="mb-2 flex items-center justify-between"><span className="text-sm font-semibold">{day}</span><span className="text-xs text-muted-foreground">Choose at least two consecutive slots</span></div><div className="grid grid-cols-4 gap-2 sm:grid-cols-7">{times.map(time => <button type="button" key={time} onClick={() => toggleSlot(day, time)} className={`rounded-md border px-1 py-2 text-xs ${value.slots[day]?.includes(time) ? 'border-primary bg-primary text-primary-foreground' : 'bg-card'}`}>{time}</button>)}</div></div>)}</div>;
}
