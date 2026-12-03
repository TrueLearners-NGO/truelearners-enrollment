import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { completeFamilyPortalSignupWithMagicLink } from '../functions/clerkPortal.functions';

const CHANNEL = 'tl-family-signup-magic';
export const Route = createFileRoute('/sign-up-return')({ ssr: false, component: SignupMagicReturn });
function SignupMagicReturn() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [fallback, setFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined' || !token) { setFallback(true); return; }
    const channel = new BroadcastChannel(CHANNEL);
    const receive = (event: MessageEvent<{ type?: string; sessionToken?: string; email?: string; returnPath?: string }>) => { if (event.data?.type === 'magic-link-complete') { if (event.data.sessionToken && event.data.email) { localStorage.setItem('tl-parent-session', event.data.sessionToken); localStorage.setItem('tl-parent-email', event.data.email); } setComplete(true); window.clearTimeout(timer); const path = event.data.returnPath?.startsWith('/') && !event.data.returnPath.startsWith('//') ? event.data.returnPath : '/'; window.setTimeout(() => window.location.assign(path), 900); } };
    channel.addEventListener('message', receive);
    channel.postMessage({ type: 'magic-link-opened', token });
    const timer = window.setTimeout(() => setFallback(true), 1400);
    return () => { channel.removeEventListener('message', receive); channel.close(); window.clearTimeout(timer); };
  }, [token]);
  async function finish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await completeFamilyPortalSignupWithMagicLink({ data: { token, password } });
      localStorage.setItem('tl-parent-session', result.sessionToken); localStorage.setItem('tl-parent-email', result.email);
      if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel(CHANNEL); channel.postMessage({ type: 'magic-link-complete', ...result }); channel.close(); }
      setComplete(true); window.setTimeout(() => window.location.assign(result.returnPath || '/'), 900);
    } catch (err) { setError(err instanceof Error ? err.message : 'This signup link could not be used. Request a new verification email.'); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-background p-5"><section className="w-full max-w-md space-y-4 rounded-3xl border bg-card p-7 text-center shadow-xl"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-primary"><ShieldCheck className="h-6 w-6"/></div>
    {complete ? <><CheckCircle2 className="mx-auto h-10 w-10 text-primary"/><h1 className="text-2xl font-extrabold">Your account is ready</h1><p className="text-sm text-muted-foreground">Return to your Family Portal tab, or continue here.</p><Button onClick={() => window.location.assign('/')}>Open Family Portal</Button></> : !fallback ? <><h1 className="text-2xl font-extrabold">Verifying your email</h1><p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>If your signup form is still open, it will finish automatically.</p></> : <><h1 className="text-2xl font-extrabold">Finish creating your account</h1><p className="text-sm text-muted-foreground">Your email link is ready. Choose the password for your TrueLearners account; you don’t need to enter the verification code.</p><form onSubmit={finish} className="space-y-3 text-left"><div className="space-y-2"><Label htmlFor="magic-password">Password</Label><Input id="magic-password" type="password" autoComplete="new-password" minLength={8} maxLength={256} required value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters"/></div>{error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={busy}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : null}{busy ? 'Creating your account…' : 'Verify and create account'}</Button></form></>}
  </section></main>;
}
