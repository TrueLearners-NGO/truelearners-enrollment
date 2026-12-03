import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, LogIn, ShieldCheck } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@project/components/ui/dialog';
import { BrandLockup } from './BrandLockup';
import { getOpportunitiesClerkConfig, exchangeOpportunitiesClerkCode } from '../functions/clerk.functions';
import type { ApplicantIdentity } from '../hooks/useApplicantAuth';

function base64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function createVerifier() { return base64url(crypto.getRandomValues(new Uint8Array(32))); }
async function createChallenge(verifier: string) { return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))); }

export function ApplicantSignIn({ onSuccess, label = 'Sign in' }: { onSuccess: (token: string, identity: ApplicantIdentity) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const popupRef = useRef<Window | null>(null);
  useEffect(() => () => popupRef.current?.close(), []);
  const signInWithGoogle = () => {
    setBusy(true); setError('');
    const nonce = crypto.randomUUID();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`tl-opportunities-auth:${nonce}`);
    const url = new URL('/google-auth-return', window.location.origin);
    url.searchParams.set('nonce', nonce);
    const popup = window.open(url.toString(), `truelearners-opportunities-google-${nonce}`, 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { channel?.close(); setBusy(false); setError('Allow pop-ups for this site to continue with Google.'); return; }
    popupRef.current = popup;
    const cleanup = (close: boolean) => { window.removeEventListener('message', onMessage); channel?.removeEventListener('message', onChannelMessage); channel?.close(); window.clearInterval(monitor); if (close) popup.close(); popupRef.current = null; setBusy(false); };
    const accept = (message: { type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }) => {
      if (message.type !== 'truelearners-opportunities-google-session' || message.nonce !== nonce) return;
      if (!message.sessionToken || !message.email) { cleanup(true); setError('Google sign-in could not be verified. Please try again.'); return; }
      cleanup(true); onSuccess(message.sessionToken, { name: message.name ?? message.email, email: message.email, profileImageUrl: message.profileImageUrl ?? '', provider: 'google' }); setOpen(false);
    };
    const onMessage = (event: MessageEvent<{ type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }>) => {
      if (event.origin === window.location.origin && event.source === popup) accept(event.data);
    };
    const onChannelMessage = (event: MessageEvent<{ type?: string; nonce?: string; sessionToken?: string; name?: string; email?: string; profileImageUrl?: string }>) => accept(event.data);
    channel?.addEventListener('message', onChannelMessage);
    const monitor = window.setInterval(() => { if (popup.closed) cleanup(false); }, 500);
    window.addEventListener('message', onMessage);
  };

  const signIn = async () => {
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
      try {
        const result = await exchangeOpportunitiesClerkCode({ data: { code: event.data.code, verifier, redirectUri } });
        onSuccess(result.sessionToken, { name: result.name, email: result.email, profileImageUrl: result.profileImageUrl ?? '', provider: 'clerk' });
        setOpen(false);
      } catch (err) { setError(err instanceof Error ? err.message : 'Sign-in did not finish. Please try again.'); }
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
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button className="rounded-full px-5">{label}</Button></DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><div className="mb-2 flex justify-center"><BrandLockup compact/></div><DialogTitle className="text-center">Sign in to Opportunities</DialogTitle><DialogDescription className="text-center">Applicants can use a TrueLearners or Google account.</DialogDescription></DialogHeader>
      <div className="grid gap-3 pt-2"><Button onClick={() => void signIn()} disabled={busy} className="h-11 w-full">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <LogIn className="mr-2 h-4 w-4"/>}{busy ? 'Opening secure sign-in…' : 'Continue with TrueLearners account'}</Button>
        <Button onClick={signInWithGoogle} disabled={busy} variant="outline" className="h-11 w-full">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <LogIn className="mr-2 h-4 w-4"/>}Continue with Google</Button>
        <Button asChild variant="outline" className="h-11 w-full"><Link to="/admin" onClick={() => setOpen(false)}><ShieldCheck className="mr-2 h-4 w-4"/>Continue with Microsoft</Link></Button>
        <p className="text-center text-xs text-muted-foreground">Microsoft sign-in is for hiring admins only.</p>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
