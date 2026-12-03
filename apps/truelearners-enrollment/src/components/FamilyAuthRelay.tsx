import { useEffect, useRef, useState } from 'react';
import { useAuth, loginWithRedirect } from 'zitejs/auth';
import { createFamilyPortalSession } from '../functions/createFamilyPortalSession.functions';
import { getReferralAttribution } from '../lib/referral';
import { Button } from '@project/components/ui/button';
import { LoaderCircle, ShieldCheck } from 'lucide-react';

export default function FamilyAuthRelay() {
  const { user, isLoading } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sent = useRef(false);
  const nonce = new URLSearchParams(window.location.search).get('familyAuthRelay') ?? '';
  const validNonce = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce);

  useEffect(() => {
    if (!validNonce || isLoading || !user || sent.current) return;
    sent.current = true;
    setBusy(true);
    const familySignup = new URLSearchParams(window.location.search).get('familySignup') === '1';
    void createFamilyPortalSession({ data: { familySignup, ...(familySignup ? getReferralAttribution() : {}) } }).then(({ sessionToken, email }) => {
      const message = { type: 'truelearners-family-session', nonce, sessionToken, email };
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(`tl-family-auth:${nonce}`);
        channel.postMessage(message);
        channel.close();
      }
      try { window.opener?.postMessage(message, window.location.origin); } catch { /* BroadcastChannel is the primary same-origin relay. */ }
      window.close();
    }).catch(err => {
      sent.current = false;
      setError(err instanceof Error ? err.message : 'This sign-in could not be linked to a family portal.');
    }).finally(() => setBusy(false));
  }, [nonce, validNonce, isLoading, user]);

  return <main className="grid min-h-screen place-items-center bg-background p-5 text-foreground"><section className="w-full max-w-md space-y-4 rounded-3xl border bg-card p-7 text-center shadow-xl">
    <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-primary"><ShieldCheck className="h-6 w-6"/></div>
    <h1 className="text-2xl font-extrabold">Secure family portal sign-in</h1>
    {!validNonce ? <p className="text-sm text-destructive">This sign-in link is incomplete. Close this window and try again from the family portal.</p> : isLoading || busy ? <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>Linking your family portal securely…</p> : user ? <p className="text-sm text-muted-foreground">Finishing sign-in. This window will close when you’re returned to the portal.</p> : <><p className="text-sm text-muted-foreground">Sign in here. When it’s complete, your family portal will open without leaving the embedded page.</p><Button className="w-full" onClick={() => { setError(''); loginWithRedirect({ redirectUrl: window.location.href }); }}>Continue with Google</Button></>}
    {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
  </section></main>;
}
