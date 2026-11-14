import { useEffect, useState } from 'react';
import { History, RefreshCw, Search } from 'lucide-react';
import { getAuditLogs } from '../lib/staffApi';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { toast } from 'sonner';

type Log = Awaited<ReturnType<typeof getAuditLogs>>['logs'][number];
export function AuditView() {
  const [logs, setLogs] = useState<Log[]>([]); const [search, setSearch] = useState(''); const [category, setCategory] = useState('all'); const [loading, setLoading] = useState(true);
  const load = () => { setLoading(true); getAuditLogs({}).then(result => setLogs(result.logs)).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load the audit history.')).finally(() => setLoading(false)); };
  useEffect(load, []);
  const categories = ['Access', 'Application', 'Student', 'Attendance', 'Course', 'Communication', 'Other'];
  const filtered = logs.filter(row => (category === 'all' || row.category === category) && `${row.action} ${row.actorName} ${row.entityType} ${row.details}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><div className="flex items-center gap-2"><History className="h-5 w-5 text-primary"/><h2 className="text-xl font-extrabold">Administrative audit history</h2></div><p className="mt-1 text-sm text-muted-foreground">Review staff dashboard access and recorded changes. Tracking starts from deployment.</p></div><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button></div>
    <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_220px]"><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><Input className="pl-9" placeholder="Search action, staff, or record…" value={search} onChange={e => setSearch(e.target.value)}/></div><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue placeholder="All activity"/></SelectTrigger><SelectContent><SelectItem value="all">All activity</SelectItem>{categories.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
    <div className="table-wrap"><table className="staff-table"><thead><tr><th>When</th><th>Staff member</th><th>Action</th><th>Record</th><th>Details</th></tr></thead><tbody>{filtered.map(row => <tr key={row.id}><td className="whitespace-nowrap">{row.occurredAt ? new Date(row.occurredAt).toLocaleString() : '—'}</td><td>{row.actorName}</td><td><span className="status-pill">{row.category}</span><p className="mt-1 font-semibold">{row.action}</p></td><td>{row.entityType || '—'}<span className="block max-w-40 truncate font-mono text-xs text-muted-foreground" title={row.entityId}>{row.entityId}</span></td><td className="whitespace-pre-wrap">{row.details || '—'}</td></tr>)}{!filtered.length && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">{loading ? 'Loading audit history…' : 'No activity matches those filters.'}</td></tr>}</tbody></table></div><p className="text-xs text-muted-foreground">Showing up to 500 recent events. Staff dashboard visits are recorded when the app opens; this is not a platform sign-in log.</p>
  </div>;
}
