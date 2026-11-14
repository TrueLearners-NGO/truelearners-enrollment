import { useEffect, useMemo, useState } from 'react';
import { Check, LoaderCircle, Search, ShieldCheck, UserPlus, UserRoundX } from 'lucide-react';
import { getEnrollmentAccess, revokeEnrollmentAccess, saveEnrollmentAccess, type GetEnrollmentAccessOutputType } from '../lib/staffApi';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@project/components/ui/alert-dialog';
import { Badge } from '@project/components/ui/badge';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Textarea } from '@project/components/ui/textarea';
import { toast } from 'sonner';

type Data = GetEnrollmentAccessOutputType;
type Access = { id: string; familyEmail?: string; guardianName?: string; accessStatus?: string; adminNotes?: string; hasAccount?: boolean; existingUser?: boolean };

export function EnrollmentAccessView() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [email, setEmail] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState('');
  const [revoke, setRevoke] = useState<Access | null>(null);
  const refresh = () => getEnrollmentAccess({}).then(setData).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load family access.')).finally(() => setLoading(false));
  useEffect(() => { void refresh(); }, []);

  const accounts = useMemo(() => new Map((data?.users ?? []).map(user => [user.email.toLowerCase(), user])), [data]);
  const rows = useMemo(() => {
    if (!data) return [];
    const byEmail = new Map(data.access.map(row => [(row.familyEmail ?? '').toLowerCase(), row]));
    const combined: Access[] = [
      ...data.access.map(row => ({ ...row, hasAccount: accounts.has((row.familyEmail ?? '').toLowerCase()) })),
      ...data.users.filter(user => !byEmail.has(user.email.toLowerCase())).map(user => ({ id: `account:${user.id}`, familyEmail: user.email, guardianName: user.name, accessStatus: 'No access entry', adminNotes: '', hasAccount: true, existingUser: true })),
    ];
    return combined.filter(row => `${row.guardianName ?? ''} ${row.familyEmail ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  }, [data, accounts, search]);
  const add = async (event: React.FormEvent) => {
    event.preventDefault(); setErrors('');
    if (!guardianName.trim()) { setErrors('Enter the parent or guardian name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErrors('Enter a valid family email.'); return; }
    setBusy(true);
    try { await saveEnrollmentAccess({ email: email.trim(), guardianName: guardianName.trim(), notes }); toast.success('Family approved for Enrollment sign-in.'); setEmail(''); setGuardianName(''); setNotes(''); await refresh(); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save access.'); }
    finally { setBusy(false); }
  };
  const confirmRevoke = async () => {
    if (!revoke) return; setBusy(true);
    try { await revokeEnrollmentAccess({ email: revoke.familyEmail ?? '', guardianName: revoke.guardianName ?? '' }); toast.success('Family sign-in access revoked.'); setRevoke(null); await refresh(); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not revoke access.'); }
    finally { setBusy(false); }
  };

  return <div className="space-y-6">
    <div className="grid gap-3 sm:grid-cols-2"><div className="metric-card"><p className="text-sm text-muted-foreground">Enrollment accounts</p><p className="mt-1 text-2xl font-extrabold">{data?.users.length ?? '—'}</p></div><div className="metric-card"><p className="text-sm text-muted-foreground">Approved family emails</p><p className="mt-1 text-2xl font-extrabold">{(data?.access ?? []).filter(row => row.accessStatus === 'Active').length}</p></div></div>
    <div className="rounded-2xl border border-primary/20 bg-accent/50 p-4 text-sm"><div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary"/><p>Adding an email allows that family to use the Enrollment app’s email-code sign-in. It doesn’t create a password or force sign-in to submit the public form. Existing families with registrations can still sign in unless their access is explicitly revoked.</p></div></div>
    <form onSubmit={add} className="rounded-2xl border bg-card p-5"><h2 className="mb-4 flex items-center gap-2 font-extrabold"><UserPlus className="h-4 w-4 text-primary"/>Approve a family email</h2><div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor="access-name">Parent or guardian</Label><Input id="access-name" value={guardianName} onChange={event => setGuardianName(event.target.value)} placeholder="Full name"/></div><div><Label htmlFor="access-email">Family email</Label><Input id="access-email" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="family@example.com"/></div></div><div className="mt-3"><Label htmlFor="access-notes">Admin notes (optional)</Label><Textarea id="access-notes" value={notes} onChange={event => setNotes(event.target.value)} rows={2} placeholder="Internal note"/></div>{errors && <p className="mt-2 text-sm text-destructive" role="alert">{errors}</p>}<Button type="submit" className="mt-4" disabled={busy}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <UserPlus className="mr-2 h-4 w-4"/>}Approve family</Button></form>
    <section className="overflow-hidden rounded-2xl border bg-card"><div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-extrabold">Family access</h2><p className="text-sm text-muted-foreground">Current Enrollment-app accounts and approved email addresses.</p></div><div className="relative sm:w-72"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"/><Input className="pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name or email"/></div></div>
      {loading ? <div className="p-8 text-center text-muted-foreground"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading family access…</div> : rows.length ? <div className="divide-y">{rows.map(row => <AccessRow key={row.id} row={row} hasAccount={accounts.has((row.familyEmail ?? '').toLowerCase())} onRevoke={() => setRevoke(row)}/>)}</div> : <p className="p-8 text-center text-sm text-muted-foreground">No family access entries match your search.</p>}
      {!loading && data?.users.length ? <div className="border-t bg-muted/30 p-4 text-sm text-muted-foreground">{data.users.filter(user => !(data.access ?? []).some(row => (row.familyEmail ?? '').toLowerCase() === user.email.toLowerCase())).length} existing account(s) have no explicit access record. Accounts tied to a prior registration remain eligible to sign in.</div> : null}
    </section>
    <AlertDialog open={!!revoke} onOpenChange={open => !open && setRevoke(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Revoke family sign-in?</AlertDialogTitle><AlertDialogDescription>{revoke?.familyEmail} will no longer be able to sign in to the Enrollment app. Their registration records are not deleted.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); void confirmRevoke(); }}><UserRoundX className="mr-2 h-4 w-4"/>Revoke access</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}

function AccessRow({ row, hasAccount, onRevoke }: { row: Access; hasAccount: boolean; onRevoke: () => void }) {
  const active = row.accessStatus === 'Active' || row.accessStatus === 'No access entry';
  const label = row.accessStatus === 'Active' ? 'Approved' : row.accessStatus === 'Revoked' ? 'Revoked' : 'No approval entry';
  return <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="font-bold">{row.guardianName || 'Family'}</p><p className="truncate text-sm text-muted-foreground">{row.familyEmail}</p>{row.adminNotes && <p className="mt-1 text-xs text-muted-foreground">{row.adminNotes}</p>}</div><div className="flex shrink-0 items-center gap-2">{hasAccount && <Badge variant="outline"><Check className="mr-1 h-3 w-3"/>Account exists</Badge>}<Badge variant={row.accessStatus === 'Active' ? 'default' : 'secondary'}>{label}</Badge>{active && <Button type="button" variant="outline" size="sm" onClick={onRevoke}>Revoke</Button>}</div></div>;
}
