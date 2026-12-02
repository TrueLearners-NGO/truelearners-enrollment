import { useEffect, useRef, useState } from 'react';
import { signInWithMoodle } from '../functions/signInWithMoodle.functions';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Toaster } from '@project/components/ui/sonner';
import { ArrowLeft, BookOpen, GraduationCap, LoaderCircle, Mail, ShieldCheck } from 'lucide-react';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';
type Screen = 'choose' | 'login' | 'signup';
type RelayMessage = { type: 'truelearners-family-session'; nonce: string; sessionToken: string };

export default function FamilySignIn({ error, onMoodle, onSession, onClear }: { error: string; onMoodle: (token: string) => void; onSession: (token: string) => void; onClear: () => void }) {
  const [screen, setScreen] = useState<Screen>('choose');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const cleanupRef = useRef<() => void>(() => {});
  useEffect(() => () => cleanupRef.current(), []);

  const startAccountSignIn = () => {
    if (accountBusy) return;
    onClear(); setLocalError('');
    const nonce = crypto.randomUUID();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`tl-family-auth:${nonce}`);
    let popup: Window | null = null;
    let active = true;
    const finish = (closePopup: boolean) => {
      if (!active) return;
      active = false;
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('focus', onWindowFocus);
      channel?.removeEventListener('message', onChannelMessage);
      channel?.close();
      if (closePopup) popup?.close();
      setAccountBusy(false);
    };
    const accept = (message: RelayMessage) => {
      if (message?.type !== 'truelearners-family-session' || message.nonce !== nonce || !/^[a-f0-9]{64}$/.test(message.sessionToken)) return;
      finish(true); onSession(message.sessionToken);
    };
    const onChannelMessage = (event: MessageEvent<RelayMessage>) => accept(event.data);
    const onWindowMessage = (event: MessageEvent<RelayMessage>) => { if (event.origin === window.location.origin && event.source === popup) accept(event.data); };
    const onWindowFocus = () => { if (popup?.closed) { finish(false); setLocalError('The sign-in window was closed before sign-in finished. Try again to reopen it.'); } };
    channel?.addEventListener('message', onChannelMessage);
    const relayUrl = new URL('/', window.location.origin);
    relayUrl.searchParams.set('familyAuthRelay', nonce);
    popup = window.open(relayUrl.toString(), `truelearners-family-sign-in-${nonce}`, 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { finish(false); setLocalError('Your browser blocked the sign-in window. Allow pop-ups for this portal, then try again.'); return; }
    window.addEventListener('message', onWindowMessage);
    window.addEventListener('focus', onWindowFocus);
    cleanupRef.current = () => finish(true);
    setAccountBusy(true);
  };

  const submitMoodle = async (event: React.FormEvent) => {
    event.preventDefault(); setLocalError(''); setBusy(true);
    try { const result = await signInWithMoodle({ data: { username: username.trim(), password } }); onMoodle(result.sessionToken); }
    catch (err) { setLocalError(err instanceof Error ? err.message : 'Sign-in did not work.'); }
    finally { setBusy(false); setPassword(''); }
  };
  const heading = screen === 'signup' ? 'Create your account' : 'Log in';
  const message = screen === 'signup' ? 'Create a TrueLearners account for your family. Use it whenever you return to the portal.' : 'Use your TrueLearners account to access your family portal.';
  return <main className="min-h-screen bg-background px-4 py-8 sm:px-6 lg:py-12"><Toaster/><div className="mx-auto grid min-h-[80vh] max-w-6xl items-center gap-8 lg:grid-cols-[1.1fr_.9fr] lg:gap-14">
    <section className="space-y-6"><img src={LOGO} alt="TrueLearners" className="h-14 max-w-56 object-contain object-left"/><div><p className="text-sm font-bold uppercase tracking-[.16em] text-muted-foreground">TrueLearners Family Portal</p><h1 className="mt-3 max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">Learn, grow, and thrive together.</h1><p className="mt-4 max-w-xl text-lg leading-7 text-muted-foreground">One place for families to follow their students’ learning, message our team, and get into Moodle.</p></div><div className="flex flex-wrap gap-3 text-sm font-semibold"><span className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><ShieldCheck className="h-4 w-4"/>Family dashboard</span><span className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><Mail className="h-4 w-4"/>Messages</span><a href="https://truelearners.org" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><BookOpen className="h-4 w-4"/>Moodle access</a></div></section>
    <section className="w-full rounded-2xl border bg-card p-6 shadow-md sm:p-8"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-accent-foreground"><GraduationCap className="h-6 w-6"/></div>
      {screen === 'choose' ? <><h2 className="mt-4 text-center text-2xl font-extrabold">Welcome to your family portal</h2><p className="mt-2 text-center text-sm text-muted-foreground">Choose how you’d like to continue.</p><div className="mt-7 grid gap-3"><Button className="w-full" onClick={() => { setScreen('login'); onClear(); }}><ShieldCheck className="mr-2 h-4 w-4"/>Log in</Button><Button variant="outline" className="w-full" onClick={() => { setScreen('signup'); onClear(); }}><Mail className="mr-2 h-4 w-4"/>Sign up</Button></div><p className="mt-5 text-center text-xs text-muted-foreground">New family? Sign up to begin enrollment.</p></> : <>
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => { setScreen('choose'); setLocalError(''); }}><ArrowLeft className="mr-2 h-4 w-4"/>Back</Button><h2 className="mt-2 text-center text-2xl font-extrabold">{heading}</h2><p className="mt-2 text-center text-sm text-muted-foreground">{message}</p>
        <div className="mt-6 space-y-3"><Button className="w-full" disabled={accountBusy} onClick={startAccountSignIn}>{accountBusy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Complete sign-in in the new window…</> : 'Continue with Google'}</Button><Button className="w-full" variant="outline" disabled={accountBusy} onClick={startAccountSignIn}><Mail className="mr-2 h-4 w-4"/>{accountBusy ? 'Complete sign-in in the new window…' : 'Email me a sign-in code'}</Button>{accountBusy && <Button className="w-full" variant="ghost" onClick={() => cleanupRef.current()}>Cancel sign-in</Button>}</div>
        {screen === 'login' && <><div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border"/>OR LOG IN<span className="h-px flex-1 bg-border"/></div><form onSubmit={submitMoodle} className="space-y-3"><div className="space-y-1.5"><Label htmlFor="family-user">Username or email</Label><Input id="family-user" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required/></div><div className="space-y-1.5"><Label htmlFor="family-password">Password</Label><Input id="family-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/></div><Button type="submit" variant="secondary" className="w-full" disabled={busy}>{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Checking…</> : 'Log in'}</Button></form></>}
        {(localError || error) && <div role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"><p>{localError || error}</p>{(localError || error).includes('parents and guardians') && <a className="mt-3 inline-flex rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground" href="https://truelearners.org" target="_blank" rel="noreferrer">Open Moodle</a>}</div>}
      </>}
    </section></div></main>;
}
