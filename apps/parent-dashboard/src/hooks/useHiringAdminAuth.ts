import { useEffect, useState } from 'react';
import { checkOpportunitiesMicrosoftSession } from '../functions/microsoft.functions';

const KEY = 'tl-opportunities-admin-access-token';
export function useHiringAdminAuth() {
  const [accessToken, setAccessToken] = useState('');
  const [identity, setIdentity] = useState<{ email: string; name: string } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem(KEY) ?? '';
    if (!saved) { setReady(true); return; }
    checkOpportunitiesMicrosoftSession({ data: { accessToken: saved } }).then(value => { setAccessToken(saved); setIdentity({ email: value.email, name: value.name }); }).catch(() => localStorage.removeItem(KEY)).finally(() => setReady(true));
  }, []);
  const accept = (token: string, value: { email: string; name: string }) => { localStorage.setItem(KEY, token); setAccessToken(token); setIdentity(value); };
  const clear = () => { localStorage.removeItem(KEY); setAccessToken(''); setIdentity(null); };
  return { accessToken, identity, ready, accept, clear };
}
