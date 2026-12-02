import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useAuth, loginWithRedirect } from 'zitejs/auth';
import { getSavedFamily } from './functions/getSavedFamily.functions';
import { toast } from 'sonner';
import { EnrollmentFlow } from './components/EnrollmentFlow';
import FamilyDashboard from './components/FamilyDashboard';
import { RemoteAgreementPage } from './components/RemoteAgreementPage';
import FamilyAuthRelay from './components/FamilyAuthRelay';

export default function App() {
  useEffect(() => {
    const embedded = window.self !== window.top;
    document.documentElement.classList.toggle('tl-embedded', embedded);
    return () => document.documentElement.classList.remove('tl-embedded');
  }, []);
  const params = new URLSearchParams(window.location.search);
  const relayNonce = params.get('familyAuthRelay');
  if (relayNonce) return <FamilyAuthRelay/>;
  const agreementToken = params.get('agreementToken');
  if (agreementToken) return <RemoteAgreementPage token={agreementToken}/>;
  return <FamilyApp/>;
}

function FamilyApp() {
  const { user, isLoading } = useAuth();
  const [familyState, setFamilyState] = useState<'checking' | 'new' | 'family' | 'student'>('checking');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollmentIdentity, setEnrollmentIdentity] = useState<{ sessionToken?: string; familyEmail: string } | null>(null);
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem('tl-parent-session') ?? '');

  useEffect(() => {
    if (isLoading) return;
    if (!user) { setFamilyState('checking'); return; }
    let cancelled = false;
    getSavedFamily({ data: {} }).then(({ family, studentAccount }) => {
      if (!cancelled) setFamilyState(family?.learners.length ? 'family' : studentAccount ? 'student' : 'new');
    }).catch(() => { if (!cancelled) setFamilyState('new'); });
    return () => { cancelled = true; };
  }, [user, isLoading]);

  if (isLoading || (user && familyState === 'checking')) return <LoadingScreen/>;
  if (user && familyState === 'student') return <StudentOnlyNotice/>;
  if ((enrolling && (Boolean(user) || Boolean(enrollmentIdentity?.sessionToken))) || (user && familyState === 'new')) {
    return <EnrollmentFlow
      sessionToken={enrollmentIdentity?.sessionToken}
      familyEmail={user?.email ?? enrollmentIdentity?.familyEmail ?? ''}
      onCompleted={() => { setEnrolling(false); setEnrollmentIdentity(null); setFamilyState('family'); }}
      onCancel={familyState === 'family' ? () => { setEnrolling(false); setEnrollmentIdentity(null); } : undefined}
    />;
  }
  const startEnrollment = (familyEmail: string, portalSessionToken: string) => {
    if (!user && !portalSessionToken) {
      toast.error('Your family portal session has expired. Please sign in again.');
      loginWithRedirect();
      return;
    }
    setEnrollmentIdentity({ sessionToken: portalSessionToken || undefined, familyEmail: user?.email ?? familyEmail });
    setEnrolling(true);
  };
  return <FamilyDashboard key={`${user?.id ?? 'moodle'}-${sessionToken}`} onEnroll={startEnrollment}/>;
}

function StudentOnlyNotice() {
  return <main className="grid min-h-screen place-items-center bg-background p-5"><section className="w-full max-w-lg rounded-2xl border bg-card p-8 text-center shadow-sm"><div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-foreground">🎓</div><h1 className="mt-4 text-2xl font-extrabold">This portal is for parents and guardians</h1><p className="mt-2 text-muted-foreground">Student accounts can continue learning in Moodle. Open it below to access your courses.</p><a className="mt-6 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 font-semibold text-primary-foreground" href="https://truelearners.org" target="_blank" rel="noreferrer">Open Moodle</a></section></main>;
}

function LoadingScreen() {
  return <div className="grid min-h-screen place-items-center bg-background text-muted-foreground"><div className="text-center"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p className="font-semibold">Loading your family portal…</p></div></div>;
}
