import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, LoaderCircle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Button } from '@project/components/ui/button';
import { AdminShell } from './admin';
import { useHiringAdminAuth } from '../hooks/useHiringAdminAuth';
import { getAdminOverview, listPipeline, updateApplicationStage } from '../functions/jobs.functions';

type Candidate = { id: string; stage: string; submittedAt: string; availability: string; rating: number; name: string; email: string };
const stages = ['New', 'Reviewing', 'Interview', 'Offered', 'Hired', 'Rejected', 'Withdrawn'] as const;
export const Route = createFileRoute('/admin/pipeline/$jobId')({ component: Pipeline });
function Pipeline() {
  const { jobId } = Route.useParams();
  const auth = useHiringAdminAuth();
  const [jobTitle, setJobTitle] = useState('Hiring pipeline');
  const [rows, setRows] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [day, setDay] = useState('Any day');
  const [pendingMove, setPendingMove] = useState<{ candidate: Candidate; stage: string } | null>(null);
  const [sharedMessage, setSharedMessage] = useState('');
  const [emailApplicant, setEmailApplicant] = useState(false);
  useEffect(() => {
    if (!auth.accessToken) return;
    Promise.all([getAdminOverview({ data: { accessToken: auth.accessToken } }), listPipeline({ data: { accessToken: auth.accessToken, jobId } })]).then(([overview, candidates]) => {
      setJobTitle(overview.jobs.find(item => item.id === jobId)?.title ?? 'Hiring pipeline'); setRows(candidates as Candidate[]);
    }).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load pipeline.')).finally(() => setLoading(false));
  }, [auth.accessToken, jobId]);
  const visible = useMemo(() => rows.filter(row => row.name.toLowerCase().includes(search.toLowerCase()) && (day === 'Any day' || row.availability.toLowerCase().includes(day.toLowerCase()))), [rows, search, day]);
  const move = async () => {
    if (!pendingMove) return;
    const { candidate, stage } = pendingMove; const old = candidate.stage;
    setRows(current => current.map(row => row.id === candidate.id ? { ...row, stage } : row));
    setPendingMove(null);
    try { await updateApplicationStage({ data: { accessToken: auth.accessToken, id: candidate.id, stage: stage as typeof stages[number], sharedMessage, emailApplicant } }); toast.success(`Moved ${candidate.name} to ${stage}.`); }
    catch (error) { setRows(current => current.map(row => row.id === candidate.id ? { ...row, stage: old } : row)); toast.error(error instanceof Error ? error.message : 'Could not move candidate.'); }
    setSharedMessage(''); setEmailApplicant(false);
  };
  if (!auth.ready) return <PipelineLoading/>;
  if (!auth.identity) return <main className="grid min-h-screen place-items-center p-6 text-center">Please sign in with Microsoft from the <Link to="/admin" className="ml-1 underline">hiring dashboard</Link>.</main>;
  return <AdminShell email={auth.identity.email} onSignOut={auth.clear} active="Jobs"><main className="min-w-0 p-5 sm:p-8"><div className="mx-auto max-w-[1600px]"><Link to="/admin" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4"/>Jobs</Link><div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Hiring pipeline</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">{jobTitle}</h1><p className="mt-1 text-sm text-muted-foreground">{visible.length} candidates · move an applicant from the menu on their card</p></div><div className="flex flex-wrap gap-2"><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"/><Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search candidates" className="w-52 pl-9"/></label><select aria-label="Filter candidates by available day" value={day} onChange={event => setDay(event.target.value)} className="rounded-md border bg-card px-3 text-sm"><option>Any day</option>{['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map(value => <option key={value}>{value}</option>)}</select></div></div>
      {loading ? <PipelineLoading/> : <div className="mt-6 flex gap-3 overflow-x-auto pb-4">{stages.map(stage => { const candidates = visible.filter(row => row.stage === stage); return <section key={stage} className="w-[250px] shrink-0 rounded-2xl bg-muted/60 p-3"><header className="flex items-center justify-between px-1 pb-3"><h2 className="text-sm font-bold">{stage}</h2><span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground">{candidates.length}</span></header><div className="space-y-2">{candidates.map(candidate => <article key={candidate.id} className="rounded-xl border bg-card p-3 shadow-sm"><Link to="/admin/applications/$id" params={{ id: candidate.id }} className="block"><p className="font-semibold hover:text-primary">{candidate.name}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{candidate.email}</p><p className="mt-2 text-xs text-muted-foreground">{candidate.submittedAt ? `Applied ${new Date(candidate.submittedAt).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}` : 'Application received'}</p><p className="mt-1 line-clamp-2 text-xs text-secondary">{candidate.availability || 'Availability not supplied'}</p><p className="mt-2 text-xs tracking-widest text-accent">{'★'.repeat(Math.max(0, Math.min(5, candidate.rating)))}{'☆'.repeat(5 - Math.max(0, Math.min(5, candidate.rating)))}</p></Link><label className="mt-3 block border-t pt-2 text-[11px] text-muted-foreground">Move to<select value={candidate.stage} onChange={event => { setSharedMessage(''); setEmailApplicant(false); setPendingMove({ candidate, stage: event.target.value }); }} className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-xs text-foreground">{stages.map(option => <option key={option}>{option}</option>)}</select></label></article>)}</div>{!candidates.length && <p className="rounded-lg border border-dashed bg-background/60 p-4 text-center text-xs text-muted-foreground">No candidates</p>}</section>; })}</div>}<Dialog open={Boolean(pendingMove)} onOpenChange={open => { if (!open) setPendingMove(null); }}><DialogContent><DialogHeader><DialogTitle>Move {pendingMove?.candidate.name} to {pendingMove?.stage}?</DialogTitle><DialogDescription>The applicant will see the stage update. Add an optional message and choose whether to email it.</DialogDescription></DialogHeader><Textarea value={sharedMessage} onChange={event => setSharedMessage(event.target.value)} placeholder="Optional note for the applicant" rows={4}/><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={emailApplicant} onChange={event => setEmailApplicant(event.target.checked)}/>Email this update to the applicant</label><DialogFooter><Button variant="outline" onClick={() => setPendingMove(null)}>Cancel</Button><Button onClick={() => void move()}>Update stage</Button></DialogFooter></DialogContent></Dialog></div></main></AdminShell>;
}
function PipelineLoading() { return <div className="flex items-center gap-2 p-8 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>Loading candidates…</div>; }
