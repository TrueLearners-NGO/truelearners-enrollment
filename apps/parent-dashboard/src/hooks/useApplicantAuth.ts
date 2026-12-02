import { useEffect, useState } from 'react';
import { getOpportunitiesApplicant, signOutOpportunitiesApplicant } from '../functions/clerk.functions';

export type ApplicantIdentity = { name: string; email: string };
const KEY = 'tl-opportunities-session';
export function useApplicantAuth() {
  const [sessionToken, setSessionToken] = useState('');
  const [identity, setIdentity] = useState<ApplicantIdentity | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem(KEY) ?? '';
    if (!saved) { setReady(true); return; }
    getOpportunitiesApplicant({ data: { sessionToken: saved } }).then(value => { setSessionToken(saved); setIdentity(value); }).catch(() => localStorage.removeItem(KEY)).finally(() => setReady(true));
  }, []);
  const accept = (token: string, value: ApplicantIdentity) => { localStorage.setItem(KEY, token); setSessionToken(token); setIdentity(value); };
  const clear = () => { const token = sessionToken; localStorage.removeItem(KEY); setSessionToken(''); setIdentity(null); if (token) void signOutOpportunitiesApplicant({ data: { sessionToken: token } }).catch(() => {}); };
  return { sessionToken, identity, ready, accept, clear };
}
