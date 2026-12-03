import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle, LogIn, ShieldCheck, UserRoundPlus, Mail, CheckCircle2 } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@project/components/ui/dialog';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { BrandLockup } from './BrandLockup';
import { getOpportunitiesClerkConfig, exchangeOpportunitiesClerkCode } from '../functions/clerk.functions';
import { completeOpportunitiesSignup, completeOpportunitiesSignupWithMagicLink, startOpportunitiesSignup } from '../functions/signup.functions';
import { getReferralAttribution } from '../lib/referral';
import type { ApplicantIdentity } from '../hooks/useApplicantAuth';

function base64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function createVerifier() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
async function createChallenge(verifier: string) { return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))); }
type SignupStage = 'details' | 'verify';
type SignupResult = { sessionToken: string; identity: ApplicantIdentity; returnPath: string };
const MAGIC_CHANNEL = 'tl-opportunities-signup-magic';

export function ApplicantSignIn({ onSuccess, label = 'Sign in' }: { onSuccess: (token: string, identity: ApplicantIdentity) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [signupStage, setSignupStage] = useState<SignupStage>('details');
  const [firstName, setFirstName] = useState(''); const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(''); const [username, setUsername] = useState('');
  const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const popupRef = useRef<Window | null>(null);
  const handledToken = useRef('');
  useEffect(() => () => popupRef.current?.close(), []);
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  useEffect(() => {
    if (mode !== 'signup' || signupStage !== 'verify' || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(MAGIC_CHANNEL);
    const receive = (event: MessageEvent<{ type?: string; token?: string }>) => {
      if (event.data?.type !== 'magic-link-opened' || !event.data.token || handledToken.current === event.data.token) return;
      handledToken.current = event.data.token; setBusy(true); setError('');
      void completeOpportunitiesSignupWithMagicLink({ data: { token: event.data.token, password } }).then(result => {
        channel.postMessage({ type: 'magic-link-complete', ...result });
        acceptSignup(result);
      }).catch(err => { handledToken.current = ''; setError(err instanceof Error ? err.message : 'This verification link could not finish signup.'); }).finally(() => setBusy(false));
    };
    channel.addEventListener('message', receive);
    return () => { channel.removeEventListener('message', receive); channel.close(); };
  }, [mode, signupStage, password]);

  const acceptSignup = (result: SignupResult) => { onSuccess(result.sessionToken, result.identity); setOpen(false); };
  const signInWithGoogle = () => {
    getReferralAttribution();
    setBusy(true); setError('');
    const nonce = crypto.randomUUID();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`tl-opportunities-auth:${nonce}`);
    const url = new URL('/google-auth-return', window.location.origin);
    url.searchParams.set('nonce', nonce);
    const popup = window.open(url.toString(), `truelearners-opportunities-google-${nonce}`, 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { channel?.close(); setBusy(false); setError('Allow pop-ups for this site to continue with Google.'); return; }
    popupRef.current = popup;
    let active = true;
    const cleanup = (close: boolean) => { if (!active) return; active = false; window.removeEventListener('message', onMessage); channel?.removeEventListener('message', onChannelMessage); channel?.close(); window.clearInterval(monitor); if (close) popup.close(); popupRef.current = null; setBusy(false); };
    const accept = (message: { type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }) => {
      if (message.type !== 'truelearners-opportunities-google-session' || message.nonce !== nonce) return;
      if (!message.sessionToken || !message.email) { cleanup(true); setError('Google sign-in could not be verified. Please try again.'); return; }
      cleanup(true); onSuccess(message.sessionToken, { name: message.name ?? message.email, email: message.email, profileImageUrl: message.profileImageUrl ?? '', provider: 'google' }); setOpen(false);
    };
    const onMessage = (event: MessageEvent<{ type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }>) => { if (event.origin === window.location.origin && event.source === popup) accept(event.data); };
    const onChannelMessage = (event: MessageEvent<{ type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }>) => accept(event.data);
    channel?.addEventListener('message', onChannelMessage);
    const monitor = window.setInterval(() => { if (popup.closed) { cleanup(false); setError('Google sign-in was closed before it finished. Please try again.'); } }, 500);
    window.addEventListener('message', onMessage);
  };

  const signIn = async () => {
    getReferralAttribution();
    setBusy(true); setError('');
    const popup = window.open('about:blank', 'truelearners-opportunities-auth', 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { setBusy(false); setError('Allow pop-ups for this site to sign in securely, including when it is embedded.'); return; }
    popupRef.current = popup;
    const state = crypto.randomUUID();
    const verifier = await createVerifier();
    const redirectUri = new URL('/sign-in-return', window.location.origin).toString();
    const onMessage = async (event: MessageEvent<{ type?: string; code?: string; state?: string; error?: string }>) => {
      if (event.origin !== window.location.origin || event.source !== popup || event.data?.type !== 'truelearners-opportunities-auth') return;
      window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null;
      if (event.data.state !== state || !event.data.code) { setError(event.data.error || 'Sign-in could not be verified. Please try again.'); setBusy(false); return; }
      try { const result = await exchangeOpportunitiesClerkCode({ data: { code: event.data.code, verifier, redirectUri, ...getReferralAttribution() } }); onSuccess(result.sessionToken, { name: result.name, email: result.email, profileImageUrl: result.profileImageUrl ?? '', provider: 'clerk' }); setOpen(false); }
      catch (err) { setError(err instanceof Error ? err.message : 'Sign-in did not finish. Please try again.'); }
      finally { setBusy(false); }
    };
    window.addEventListener('message', onMessage);
    try {
      const config = await getOpportunitiesClerkConfig();
      const url = new URL(config.authorizationEndpoint);
      url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid profile email', state, code_challenge: await createChallenge(verifier), code_challenge_method: 'S256' }).toString();
      popup.location.href = url.toString();
    } catch (err) { window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null; setError(err instanceof Error ? err.message : 'TrueLearners sign-in is not ready.'); setBusy(false); }
  };

  async function requestSignupEmail() {
    setError(''); setBusy(true);
    try {
      await startOpportunitiesSignup({ data: { firstName, lastName, email, username, returnPath: `${window.location.pathname}${window.location.search}` || '/', ...getReferralAttribution() } });
      setSignupStage('verify'); setResendIn(60);
    } catch (err) { setError(err instanceof Error ? err.message : 'We could not send a verification email.'); }
    finally { setBusy(false); }
  }
  async function sendSignupEmail(event: FormEvent<HTMLFormElement>) { event.preventDefault(); await requestSignupEmail(); }
  async function resendSignupEmail() { if (resendIn === 0) await requestSignupEmail(); }
  async function verifySignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    try { acceptSignup(await completeOpportunitiesSignup({ data: { firstName, lastName, email, username, password, code } })); }
    catch (err) { setError(err instanceof Error ? err.message : 'We could not verify your code. Please try again.'); }
    finally { setBusy(false); }
  }
  const resetSignup = () => { setMode('login'); setSignupStage('details'); setError(''); setCode(''); setPassword(''); };

  return <Dialog open={open} onOpenChange={value => { setOpen(value); if (!value) resetSignup(); }}>
    <DialogTrigger asChild><Button className="rounded-full px-5">{label}</Button></DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><div className="mb-2 flex justify-center"><BrandLockup compact/></div><DialogTitle className="text-center">{mode === 'signup' ? signupStage === 'verify' ? 'Verify your email' : 'Create an applicant account' : 'Sign in to Opportunities'}</DialogTitle><DialogDescription className="text-center">{mode === 'signup' ? signupStage === 'verify' ? `Enter the code sent to ${email}, or use the secure link in that email.` : 'Create your TrueLearners account to apply and track your progress.' : 'Applicants can use a TrueLearners or Google account.'}</DialogDescription></DialogHeader>
      {mode === 'login' ? <div className="grid gap-3 pt-2"><Button onClick={() => void signIn()} disabled={busy} className="h-11 w-full">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <LogIn className="mr-2 h-4 w-4"/>}{busy ? 'Opening secure sign-in…' : 'Continue with TrueLearners account'}</Button><Button onClick={signInWithGoogle} disabled={busy} variant="outline" className="h-11 w-full">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <LogIn className="mr-2 h-4 w-4"/>}Continue with Google</Button><Button asChild variant="outline" className="h-11 w-full"><Link to="/admin" onClick={() => setOpen(false)}><ShieldCheck className="mr-2 h-4 w-4"/>Continue with Microsoft</Link></Button><p className="text-center text-xs text-muted-foreground">Microsoft sign-in is for hiring admins only.</p><Button variant="ghost" className="w-full" onClick={() => { setMode('signup'); setError(''); }}><UserRoundPlus className="mr-2 h-4 w-4"/>New applicant? Create an account</Button>{error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}</div> : <form className="space-y-3 pt-2" onSubmit={signupStage === 'details' ? sendSignupEmail : verifySignup}>
        {signupStage === 'details' && <><Button type="button" onClick={signInWithGoogle} disabled={busy} variant="outline" className="h-11 w-full">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <LogIn className="mr-2 h-4 w-4"/>}{busy ? 'Opening Google…' : 'Sign up with Google'}</Button><div className="flex items-center gap-3 py-1"><span className="h-px flex-1 bg-border"/><span className="text-xs text-muted-foreground">or sign up with email</span><span className="h-px flex-1 bg-border"/></div></>}
        {signupStage === 'details' ? <><div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor="ats-first">First name</Label><Input id="ats-first" autoComplete="given-name" required maxLength={100} value={firstName} onChange={event => setFirstName(event.target.value)}/></div><div className="space-y-1.5"><Label htmlFor="ats-last">Last name</Label><Input id="ats-last" autoComplete="family-name" required maxLength={100} value={lastName} onChange={event => setLastName(event.target.value)}/></div></div><div className="space-y-1.5"><Label htmlFor="ats-email">Email</Label><Input id="ats-email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={event => setEmail(event.target.value)}/></div><div className="space-y-1.5"><Label htmlFor="ats-username">Username</Label><Input id="ats-username" autoComplete="username" required minLength={4} maxLength={64} pattern="[A-Za-z0-9_-]+" value={username} onChange={event => setUsername(event.target.value)}/></div><div className="space-y-1.5"><Label htmlFor="ats-password">Password</Label><Input id="ats-password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} value={password} onChange={event => setPassword(event.target.value)}/></div><Button className="h-11 w-full" disabled={busy}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Mail className="mr-2 h-4 w-4"/>}{busy ? 'Sending verification email…' : 'Send code and magic link'}</Button></> : <><div className="space-y-1.5"><Label htmlFor="ats-password-confirm">Password</Label><Input id="ats-password-confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={256} value={password} onChange={event => setPassword(event.target.value)}/></div><div className="space-y-1.5"><Label htmlFor="ats-code">6-digit verification code</Label><Input id="ats-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}/></div><Button className="h-11 w-full" disabled={busy || code.length !== 6}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <CheckCircle2 className="mr-2 h-4 w-4"/>}{busy ? 'Verifying and creating account…' : 'Verify and create account'}</Button><Button type="button" variant="ghost" className="w-full" onClick={() => { setSignupStage('details'); setError(''); }}>Edit account details</Button><Button type="button" variant="ghost" className="w-full" disabled={busy || resendIn > 0} onClick={() => void resendSignupEmail()}>{resendIn ? `Resend in ${resendIn}s` : 'Resend code and magic link'}</Button><p className="text-center text-xs text-muted-foreground">The code and link expire in 10 minutes. Keep this page open; clicking the email link completes signup automatically.</p></>}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}<Button type="button" variant="ghost" className="w-full" onClick={resetSignup}>Back to sign in</Button>
      </form>}
    </DialogContent>
  </Dialog>;
}
