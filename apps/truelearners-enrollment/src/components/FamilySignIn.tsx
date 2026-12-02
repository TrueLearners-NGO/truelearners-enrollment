import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, GraduationCap, LoaderCircle, Mail, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { getFamilyPortalClerkConfig, exchangeFamilyPortalClerkCode } from '../functions/clerkPortal.functions';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';
type RelayMessage = { type: 'truelearners-family-session'; nonce: string; sessionToken: string; email?: string };
function base64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

export default function FamilySignIn({ error, onSession, onClear }: { error: string; onSession: (token: string, email: string) => void; onClear: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const popupRef = useRef<Window | null>(null);
  useEffect(() => () => popupRef.current?.close(), []);

  const startClerk = async (intent: 'login' | 'signup') => {
    setBusy(true); setLocalError(''); onClear();
    const popup = window.open('about:blank', 'truelearners-family-clerk', 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { setBusy(false); setLocalError('Allow pop-ups for this portal to sign in securely.'); return; }
    popupRef.current = popup;
    const state = crypto.randomUUID();
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirectUri = new URL('/sign-in-return', window.location.origin).toString();
    const onMessage = async (event: MessageEvent<{ type?: string; code?: string; state?: string; error?: string }>) => {
      if (event.origin !== window.location.origin || event.source !== popup || event.data?.type !== 'truelearners-family-clerk-auth') return;
      window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null;
      if (event.data.state !== state || !event.data.code) { setLocalError(event.data.error || 'Sign-in could not be verified. Please try again.'); setBusy(false); return; }
      try { const result = await exchangeFamilyPortalClerkCode({ data: { code: event.data.code, verifier, redirectUri } }); onSession(result.sessionToken, result.email); }
      catch (err) { setLocalError(err instanceof Error ? err.message : 'Sign-in did not finish. Please try again.'); }
      finally { setBusy(false); }
    };
    window.addEventListener('message', onMessage);
    try {
      const config = await getFamilyPortalClerkConfig();
      const url = new URL(config.authorizationEndpoint);
      url.search = new URLSearchParams({ client_id: config.clientId!, redirect_uri: redirectUri, response_type: 'code', scope: 'openid profile email', state, code_challenge: challenge, code_challenge_method: 'S256', screen_hint: intent === 'signup' ? 'signup' : 'sign_in' }).toString();
      popup.location.href = url.toString();
    } catch (err) { window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null; setLocalError(err instanceof Error ? err.message : 'TrueLearners sign-in is not ready.'); setBusy(false); }
  };

  const startGoogle = () => {
    setBusy(true); setLocalError(''); onClear();
    const nonce = crypto.randomUUID();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`tl-family-auth:${nonce}`);
    let active = true; let popup: Window | null = null;
    const finish = (close: boolean) => { if (!active) return; active = false; window.removeEventListener('message', onWindowMessage); channel?.removeEventListener('message', onChannelMessage); channel?.close(); if (close) popup?.close(); popupRef.current = null; setBusy(false); };
    const accept = (message: RelayMessage) => { if (message.type !== 'truelearners-family-session' || message.nonce !== nonce || !/^[a-f0-9]{64}$/.test(message.sessionToken)) return; finish(true); onSession(message.sessionToken, message.email ?? ''); };
    const onChannelMessage = (event: MessageEvent<RelayMessage>) => accept(event.data);
    const onWindowMessage = (event: MessageEvent<RelayMessage>) => { if (event.origin === window.location.origin && event.source === popup) accept(event.data); };
    channel?.addEventListener('message', onChannelMessage);
    const url = new URL('/', window.location.origin); url.searchParams.set('familyAuthRelay', nonce);
    popup = window.open(url.toString(), `truelearners-family-google-${nonce}`, 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { finish(false); setLocalError('Your browser blocked the sign-in window. Allow pop-ups, then try again.'); return; }
    window.addEventListener('message', onWindowMessage); popupRef.current = popup;
  };
  return <main className="min-h-screen bg-background px-4 py-8 sm:px-6 lg:py-12"><div className="mx-auto grid min-h-[80vh] max-w-6xl items-center gap-8 lg:grid-cols-[1.1fr_.9fr] lg:gap-14"><section className="space-y-6"><img src={LOGO} alt="TrueLearners" className="h-14 max-w-56 object-contain object-left"/><div><p className="text-sm font-bold uppercase tracking-[.16em] text-muted-foreground">TrueLearners Family Portal</p><h1 className="mt-3 max-w-xl text-4xl font-extrabold leading-tight sm:text-5xl">Learn, grow, and thrive together.</h1><p className="mt-4 max-w-xl text-lg leading-7 text-muted-foreground">One place for families to follow their students’ learning, message our team, and get into Moodle.</p></div><div className="flex flex-wrap gap-3 text-sm font-semibold"><span className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><ShieldCheck className="h-4 w-4"/>Family dashboard</span><span className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><Mail className="h-4 w-4"/>Messages</span><a href="https://truelearners.org" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-muted px-3 py-2"><BookOpen className="h-4 w-4"/>Moodle access</a></div></section>
    <section className="w-full rounded-2xl border bg-card p-6 shadow-md sm:p-8"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-accent-foreground"><GraduationCap className="h-6 w-6"/></div><Button variant="ghost" size="sm" className="mt-3" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); onClear(); }}><ArrowLeft className="mr-2 h-4 w-4"/>{mode === 'login' ? 'Back' : 'Back to log in'}</Button><h2 className="mt-2 text-center text-2xl font-extrabold">{mode === 'signup' ? 'Create your TrueLearners account' : 'Welcome to your family portal'}</h2><p className="mt-2 text-center text-sm text-muted-foreground">{mode === 'signup' ? 'Create your account securely with TrueLearners.' : 'Use your TrueLearners account or continue with Google.'}</p><div className="mt-6 grid gap-3"><Button className="w-full" disabled={busy} onClick={() => void startClerk(mode)}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ShieldCheck className="mr-2 h-4 w-4"/>}{busy ? 'Opening secure sign-in…' : mode === 'signup' ? 'Create account with TrueLearners' : 'Continue with TrueLearners Account'}</Button><Button className="w-full" variant="outline" disabled={busy} onClick={startGoogle}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Mail className="mr-2 h-4 w-4"/>}Continue with Google</Button></div>{busy && <Button className="mt-3 w-full" variant="ghost" onClick={() => { popupRef.current?.close(); popupRef.current = null; setBusy(false); }}>Cancel</Button>}<p className="mt-5 text-center text-xs text-muted-foreground">{mode === 'login' ? <>New family? <button className="font-semibold text-primary underline" onClick={() => setMode('signup')}>Create an account</button></> : <>Already have an account? <button className="font-semibold text-primary underline" onClick={() => setMode('login')}>Log in</button></>}</p>{(localError || error) && <div role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{localError || error}</div>}</section></div></main>;
}
