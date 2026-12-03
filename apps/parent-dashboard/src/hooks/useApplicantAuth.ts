import { useEffect, useState } from 'react';
import { getOpportunitiesApplicant, refreshOpportunitiesClerkProfile, signOutOpportunitiesApplicant } from '../functions/clerk.functions';

export type ApplicantIdentity = { name: string; email: string; profileImageUrl?: string; provider?: 'clerk' | 'google' };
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
  useEffect(() => {
    if (!sessionToken || identity?.provider !== 'clerk') return;
    const refresh = () => { if (document.visibilityState === 'visible') void refreshOpportunitiesClerkProfile({ data: { sessionToken } }).then(setIdentity).catch(() => {}); };
    refresh();
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [sessionToken, identity?.provider]);
  const accept = (token: string, value: ApplicantIdentity) => { localStorage.setItem(KEY, token); setSessionToken(token); setIdentity(value); };
  const clear = () => { const token = sessionToken; localStorage.removeItem(KEY); setSessionToken(''); setIdentity(null); if (token) void signOutOpportunitiesApplicant({ data: { sessionToken: token } }).catch(() => {}); };
  return { sessionToken, identity, ready, accept, clear };
}
