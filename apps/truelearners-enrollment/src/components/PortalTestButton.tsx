import { useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, FlaskConical, LoaderCircle, XCircle } from 'lucide-react';
import { testPortalHealth, type TestPortalHealthOutputType } from '../functions/testPortalHealth.functions';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { toast } from 'sonner';

type CheckResult = TestPortalHealthOutputType['checks'][number];

export function PortalTestButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [checks, setChecks] = useState<CheckResult[]>([]);
  const run = async () => {
    setOpen(true); setRunning(true); setChecks([]);
    try { const result = await testPortalHealth({ data: {} }); setChecks(result.checks); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not run the portal checks.'); }
    finally { setRunning(false); }
  };
  return <>
    <Button variant="outline" size={compact ? 'sm' : 'default'} className={compact ? 'justify-start' : 'w-full justify-start'} onClick={() => void run()}><FlaskConical className="mr-2 h-4 w-4"/>Test</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><FlaskConical className="h-5 w-5 text-primary"/>Portal test suite</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Safe connectivity and read checks, plus one real email sent only to test@truelearners.org. No student or enrollment records are created.</p>
        {running && <div className="flex items-center gap-2 rounded-xl bg-muted/60 p-4 text-sm"><LoaderCircle className="h-4 w-4 animate-spin text-primary"/>Running checks…</div>}
        {!!checks.length && <div className="space-y-2">{checks.map(item => <CheckRow key={item.key} item={item}/>)}</div>}
        {!running && !!checks.length && <p className="text-xs text-muted-foreground">Enrollment, profile edits, attendance submissions and document uploads are intentionally not replayed because they write to live records or external services.</p>}
        <div className="flex justify-end"><Button onClick={() => void run()} disabled={running}>{running ? 'Testing…' : 'Run again'}</Button></div>
      </DialogContent>
    </Dialog>
  </>;
}

function CheckRow({ item }: { item: CheckResult }) {
  const Icon = item.status === 'passed' ? CheckCircle2 : item.status === 'failed' ? XCircle : item.status === 'skipped' ? CircleHelp : AlertTriangle;
  const color = item.status === 'passed' ? 'text-emerald-700' : item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground';
  return <article className="flex gap-3 rounded-xl border bg-card p-3"><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`}/><div className="min-w-0"><p className="text-sm font-semibold">{item.name}<span className="ml-2 text-xs font-medium capitalize text-muted-foreground">{item.status}</span></p><p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{item.detail}</p></div></article>;
}
