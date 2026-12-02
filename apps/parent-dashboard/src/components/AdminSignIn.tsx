import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { exchangeOpportunitiesMicrosoftCode, getOpportunitiesMicrosoftConfig } from '../functions/microsoft.functions';

function b64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export function AdminSignIn({ onSuccess }: { onSuccess: (token: string, identity: { email: string; name: string }) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const popupRef = useRef<Window | null>(null);
  useEffect(() => () => popupRef.current?.close(), []);
  const signIn = async () => {
    setBusy(true); setError('');
    const popup = window.open('about:blank', 'truelearners-hiring-admin', 'popup,width=520,height=720,resizable=yes,scrollbars=yes');
    if (!popup) { setBusy(false); setError('Allow pop-ups to sign in with Microsoft.'); return; }
    popupRef.current = popup;
    const state = crypto.randomUUID();
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const redirectUri = new URL('/sign-in-return', window.location.origin).toString();
    const onMessage = async (event: MessageEvent<{ type?: string; code?: string; state?: string; error?: string }>) => {
      if (event.origin !== window.location.origin || event.source !== popup || event.data?.type !== 'truelearners-admin-auth') return;
      window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null;
      if (event.data.state !== state || !event.data.code) { setError(event.data.error || 'Microsoft sign-in could not be verified.'); setBusy(false); return; }
      try { const result = await exchangeOpportunitiesMicrosoftCode({ data: { code: event.data.code, verifier, redirectUri } }); onSuccess(result.accessToken, { email: result.email, name: result.name }); }
      catch (err) { setError(err instanceof Error ? err.message : 'This account does not have hiring-admin access.'); }
      finally { setBusy(false); }
    };
    window.addEventListener('message', onMessage);
    try {
      const { tenantId, clientId } = await getOpportunitiesMicrosoftConfig();
      const url = new URL(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`);
      url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', response_mode: 'query', redirect_uri: redirectUri, scope: 'openid profile email', state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' }).toString();
      popup.location.href = url.toString();
    } catch (err) { window.removeEventListener('message', onMessage); popup.close(); popupRef.current = null; setError(err instanceof Error ? err.message : 'Microsoft sign-in is not configured.'); setBusy(false); }
  };
  return <div className="space-y-3"><Button onClick={signIn} disabled={busy} className="rounded-full px-5">{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ShieldCheck className="mr-2 h-4 w-4"/>}{busy ? 'Opening Microsoft…' : 'Continue with Microsoft'}</Button>{error && <p className="max-w-md text-sm text-destructive" role="alert">{error}</p>}</div>;
}
