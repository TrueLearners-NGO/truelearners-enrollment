import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { loginWithRedirect, useAuth } from 'zitejs/auth';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { createGoogleApplicantSession } from '../functions/googleApplicant.functions';
import { getReferralAttribution } from '../lib/referral';

export const Route = createFileRoute('/google-auth-return')({ ssr: false, component: GoogleAuthReturn });
function GoogleAuthReturn() {
  const { user, isLoading } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sent = useRef(false);
  const nonce = new URLSearchParams(window.location.search).get('nonce') ?? '';
  const validNonce = /^[0-9a-f-]{36}$/i.test(nonce);

  useEffect(() => {
    if (!validNonce || isLoading || !user || sent.current) return;
    sent.current = true; setBusy(true);
    void createGoogleApplicantSession({ data: getReferralAttribution() }).then(result => {
      const message = { type: 'truelearners-opportunities-google-session', nonce, ...result };
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(`tl-opportunities-auth:${nonce}`);
        channel.postMessage(message);
        channel.close();
      }
      try { window.opener?.postMessage(message, window.location.origin); } catch { /* BroadcastChannel is the primary same-origin relay. */ }
      window.close();
    }).catch(err => { sent.current = false; setError(err instanceof Error ? err.message : 'Google sign-in could not be linked to your applicant profile.'); }).finally(() => setBusy(false));
  }, [isLoading, nonce, user, validNonce]);

  return <main className="grid min-h-screen place-items-center bg-background p-5 text-foreground"><section className="w-full max-w-md space-y-4 rounded-3xl border bg-card p-7 text-center shadow-xl"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-primary"><ShieldCheck className="h-6 w-6"/></div><h1 className="text-2xl font-extrabold">Sign in to TrueLearners Opportunities</h1>{!validNonce ? <p className="text-sm text-destructive">This sign-in window is incomplete. Close it and try again.</p> : isLoading || busy ? <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>Finishing secure sign-in…</p> : user ? <p className="text-sm text-muted-foreground">Returning you to the application form…</p> : <><p className="text-sm text-muted-foreground">Use your Google account to continue. This window will return you to your application.</p><Button className="w-full" onClick={() => { setError(''); loginWithRedirect({ redirectUrl: window.location.href }); }}>Continue with Google</Button></>}{error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}</section></main>;
}
