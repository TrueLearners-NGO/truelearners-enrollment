import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, ExternalLink, RefreshCw } from 'lucide-react';
import { getMoodleSetupStatus, type GetMoodleSetupStatusOutputType } from 'zitejs/api';
import { Button } from '@project/components/ui/button';

type Status = GetMoodleSetupStatusOutputType;
export function MoodleSetupView() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = () => { setLoading(true); setError(''); getMoodleSetupStatus({}).then(setStatus).catch(err => setError(err instanceof Error ? err.message : 'Could not check Moodle setup.')).finally(() => setLoading(false)); };
  useEffect(load, []);
  return <section className="max-w-3xl space-y-5"><div><h2 className="text-xl font-extrabold">Moodle setup</h2><p className="mt-1 text-sm text-muted-foreground">Only the administrator can view this status. The API token is never displayed in the SIS.</p></div>
    {error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">{error}</div> : <div className="rounded-2xl border bg-card p-5 shadow-sm"><div className="flex items-start gap-3">{loading ? <RefreshCw className="mt-1 h-5 w-5 animate-spin text-muted-foreground"/> : status?.configured ? <CheckCircle2 className="mt-1 h-5 w-5 text-primary"/> : <CircleAlert className="mt-1 h-5 w-5 text-amber-600"/>}<div><h3 className="font-bold">{loading ? 'Checking secure token…' : status?.configured ? 'Secure Moodle token is configured' : 'Moodle token is not configured'}</h3><p className="mt-1 text-sm text-muted-foreground">{loading ? ' ' : status?.configured ? 'New registrations will try Moodle account creation and course enrollment when a course ID is configured.' : 'Until a token is added, registrations will include the existing course enrollment key as the fallback.'}</p></div></div></div>}
    <div className="rounded-2xl border bg-card p-5"><h3 className="font-bold">Required Moodle setup</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground"><li>Site: <a className="font-semibold text-primary underline" href="https://truelearners.org" target="_blank" rel="noreferrer">https://truelearners.org <ExternalLink className="inline h-3 w-3"/></a></li><li>Add each Moodle course’s numeric ID in the SIS course editor. The course’s current enrollment key is retained only as the fallback.</li><li>The web-service token must allow REST calls to <code>core_user_get_users_by_field</code>, <code>core_user_create_users</code>, and <code>enrol_manual_enrol_users</code>; manual enrollment must be enabled in each course.</li><li>Store or replace the token in secure Zite Secrets as <code>ZITE_MOODLE_REST_TOKEN</code>. It cannot be safely edited in an ordinary SIS field.</li></ul><Button className="mt-4" variant="outline" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4"/>Refresh status</Button></div>
  </section>;
}
