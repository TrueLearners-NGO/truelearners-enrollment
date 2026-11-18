import { useEffect, useRef, useState } from 'react';
import { signInWithMoodle } from 'zitejs/api';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Toaster } from '@project/components/ui/sonner';
import { ArrowLeft, GraduationCap, LoaderCircle, Mail, ShieldCheck } from 'lucide-react';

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
      finish(true);
      onSession(message.sessionToken);
    };
    const onChannelMessage = (event: MessageEvent<RelayMessage>) => accept(event.data);
    const onWindowMessage = (event: MessageEvent<RelayMessage>) => {
      if (event.origin === window.location.origin && event.source === popup) accept(event.data);
    };
    const onWindowFocus = () => {
      if (popup?.closed) {
        finish(false);
        setLocalError('The sign-in window was closed before sign-in finished. Try again to reopen it.');
      }
    };
    channel?.addEventListener('message', onChannelMessage);
    const relayUrl = new URL('/', window.location.origin);
    relayUrl.searchParams.set('familyAuthRelay', nonce);
    popup = window.open(relayUrl.toString(), `truelearners-family-sign-in-${nonce}`, 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) {
      finish(false);
      setLocalError('Your browser blocked the sign-in window. Allow pop-ups for this portal, then try again.');
      return;
    }
    window.addEventListener('message', onWindowMessage);
    window.addEventListener('focus', onWindowFocus);
    cleanupRef.current = () => finish(true);
    setAccountBusy(true);
  };

  const submitMoodle = async (event: React.FormEvent) => {
    event.preventDefault(); setLocalError(''); setBusy(true);
    try { const result = await signInWithMoodle({ username: username.trim(), password }); onMoodle(result.sessionToken); }
    catch (err) { setLocalError(err instanceof Error ? err.message : 'Moodle sign-in did not work.'); }
    finally { setBusy(false); setPassword(''); }
  };
  const heading = screen === 'signup' ? 'Create your account' : 'Log in to your account';
  return <main className="grid min-h-screen place-items-center bg-background px-4 py-10"><Toaster/><section className="w-full max-w-md rounded-3xl border bg-card p-7 shadow-lg sm:p-9">
    <img src={LOGO} alt="TrueLearners" className="mx-auto mb-6 h-14 max-w-52 object-contain"/><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-accent-foreground"><GraduationCap className="h-6 w-6"/></div>
    {screen === 'choose' ? <><h1 className="mt-4 text-center text-2xl font-extrabold">TrueLearners Family Portal</h1><p className="mt-2 text-center text-sm text-muted-foreground">Create a TrueLearners account for all things TrueLearners. Use this account whenever you need to sign in to TrueLearners.</p><div className="mt-7 grid gap-3"><Button className="w-full" onClick={() => { setScreen('login'); onClear(); }}><ShieldCheck className="mr-2 h-4 w-4"/>Log in</Button><Button variant="outline" className="w-full" onClick={() => { setScreen('signup'); onClear(); }}><Mail className="mr-2 h-4 w-4"/>Sign up</Button></div></> : <>
      <Button variant="ghost" size="sm" className="mt-1" onClick={() => { setScreen('choose'); setLocalError(''); }}><ArrowLeft className="mr-2 h-4 w-4"/>Back</Button>
      <h1 className="mt-3 text-center text-2xl font-extrabold">{heading}</h1>
      <p className="mt-2 text-center text-sm text-muted-foreground">{screen === 'signup' ? 'Create a TrueLearners account for all things TrueLearners. Use it to sign in whenever you need access to TrueLearners services.' : 'Choose how you want to access your TrueLearners family account.'}</p>
      <div className="mt-6 space-y-3"><Button className="w-full" disabled={accountBusy} onClick={startAccountSignIn}>{accountBusy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Complete sign-in in the new window…</> : 'Continue with Google'}</Button><Button className="w-full" variant="outline" disabled={accountBusy} onClick={startAccountSignIn}><Mail className="mr-2 h-4 w-4"/>{accountBusy ? 'Complete sign-in in the new window…' : 'Email me a sign-in code'}</Button>{accountBusy && <Button className="w-full" variant="ghost" onClick={() => cleanupRef.current()}>Cancel sign-in</Button>}</div>
      {screen === 'login' && <><div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border"/>OR LOG IN WITH MOODLE<span className="h-px flex-1 bg-border"/></div><form onSubmit={submitMoodle} className="space-y-3"><div className="space-y-1.5"><Label htmlFor="moodle-user">Moodle username or email</Label><Input id="moodle-user" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required/></div><div className="space-y-1.5"><Label htmlFor="moodle-password">Moodle password</Label><Input id="moodle-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required/></div><Button type="submit" variant="secondary" className="w-full" disabled={busy}>{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Checking with Moodle…</> : <><GraduationCap className="mr-2 h-4 w-4"/>Login with LMS</>}</Button></form></>}
      {(localError || error) && <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{localError || error}</p>}
    </>}
  </section></main>;
}
