import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, LoaderCircle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@project/components/ui/input';
import { AdminShell } from './admin';
import { useHiringAdminAuth } from '../hooks/useHiringAdminAuth';
import { listApplicationsForTeam } from '../functions/admin.functions';
import { useDebouncedCallback } from 'use-debounce';

type Row = { id: string; name: string; email: string; jobTitle: string; stage: string; submittedAt: string; availability: string; tags: string[] };
export const Route = createFileRoute('/admin/candidates')({ component: Candidates });
function Candidates() {
  const auth = useHiringAdminAuth(); const [rows, setRows] = useState<Row[]>([]); const [query, setQuery] = useState(''); const [stage, setStage] = useState('All stages'); const [sort, setSort] = useState(false); const [loading, setLoading] = useState(true);
  const refresh = async (search = '') => { if (!auth.accessToken) return; setLoading(true); try { const result = await listApplicationsForTeam({ data: { accessToken: auth.accessToken, query: search } }); setRows(result as Row[]); } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not load candidates.'); } finally { setLoading(false); } };
  useEffect(() => { if (auth.accessToken) void refresh(''); }, [auth.accessToken]);
  const searchLater = useDebouncedCallback((value: string) => { void refresh(value); }, 350);
  const stages = useMemo(() => [...new Set(rows.map(row => row.stage))].sort(), [rows]);
  const results = useMemo(() => rows.filter(row => stage === 'All stages' || row.stage === stage).sort((a, b) => sort ? b.submittedAt.localeCompare(a.submittedAt) : a.name.localeCompare(b.name)), [rows, stage, sort]);
  if (!auth.ready) return <Loading/>;
  if (!auth.identity) return <main className="p-8">Please sign in from <Link to="/admin" className="underline">Hiring dashboard</Link>.</main>;
  return <AdminShell email={auth.identity.email} onSignOut={auth.clear} active="Candidates"><main className="p-5 sm:p-8"><div className="mx-auto max-w-7xl"><h1 className="text-3xl font-bold">Candidates</h1><p className="mt-1 text-sm text-muted-foreground">Search names, contact details, and all parsed resume text. Separate words narrow results together.</p><div className="my-5 flex flex-wrap gap-2"><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"/><Input value={query} onChange={event => { setQuery(event.target.value); searchLater(event.target.value); }} placeholder="e.g. Kubernetes Python" className="w-64 pl-9"/></label><select aria-label="Filter candidates by stage" value={stage} onChange={event => setStage(event.target.value)} className="rounded-md border bg-card px-3 text-sm"><option>All stages</option>{stages.map(item => <option key={item}>{item}</option>)}</select><button onClick={() => setSort(value => !value)} className="inline-flex items-center gap-2 rounded-md border bg-card px-3 text-sm"><ArrowUpDown className="h-4 w-4"/>{sort ? 'Newest first' : 'Name'}</button></div>{loading ? <Loading/> : <div className="overflow-hidden rounded-2xl border bg-card"><div className="grid grid-cols-[1.3fr_1.3fr_1fr_.8fr] gap-3 border-b bg-muted/50 px-4 py-3 text-xs font-semibold text-muted-foreground"><span>Candidate</span><span>Role</span><span>Stage</span><span>Applied</span></div>{results.map(row => <Link key={row.id} to="/admin/applications/$id" params={{ id: row.id }} className="grid grid-cols-[1.3fr_1.3fr_1fr_.8fr] gap-3 border-b px-4 py-4 text-sm last:border-0 hover:bg-muted/40"><span><b>{row.name}</b><span className="block truncate text-xs text-muted-foreground">{row.email}</span>{row.tags.length > 0 && <span className="mt-1 block text-[11px] text-primary">{row.tags.map(tag => `#${tag}`).join(' ')}</span>}</span><span>{row.jobTitle}</span><span><span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">{row.stage}</span></span><span className="text-xs text-muted-foreground">{row.submittedAt ? new Date(row.submittedAt).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span></Link>)}{!results.length && <p className="p-10 text-center text-sm text-muted-foreground">No candidates match this search.</p>}</div>}</div></main></AdminShell>;
}
function Loading() { return <div className="grid min-h-screen place-items-center text-muted-foreground"><LoaderCircle className="h-6 w-6 animate-spin"/></div>; }
