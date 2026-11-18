import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useAuth, loginWithRedirect } from 'zitejs/auth';
import { getSavedFamily } from 'zitejs/api';
import { toast } from 'sonner';
import { EnrollmentFlow } from './components/EnrollmentFlow';
import FamilyDashboard from './components/FamilyDashboard';
import { RemoteAgreementPage } from './components/RemoteAgreementPage';
import FamilyAuthRelay from './components/FamilyAuthRelay';

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const relayNonce = params.get('familyAuthRelay');
  if (relayNonce) return <FamilyAuthRelay/>;
  const agreementToken = params.get('agreementToken');
  if (agreementToken) return <RemoteAgreementPage token={agreementToken}/>;
  return <FamilyApp/>;
}

function FamilyApp() {
  const { user, isLoading } = useAuth();
  const [familyState, setFamilyState] = useState<'checking' | 'new' | 'family'>('checking');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollmentIdentity, setEnrollmentIdentity] = useState<{ sessionToken?: string; familyEmail: string } | null>(null);
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem('tl-parent-session') ?? '');

  useEffect(() => {
    if (isLoading) return;
    if (!user) { setFamilyState('checking'); return; }
    let cancelled = false;
    getSavedFamily({}).then(({ family }) => {
      if (!cancelled) setFamilyState(family?.learners.length ? 'family' : 'new');
    }).catch(() => { if (!cancelled) setFamilyState('new'); });
    return () => { cancelled = true; };
  }, [user, isLoading]);

  if (isLoading || (user && familyState === 'checking')) return <LoadingScreen/>;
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

function LoadingScreen() {
  return <div className="grid min-h-screen place-items-center bg-background text-muted-foreground"><div className="text-center"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p className="font-semibold">Loading your family portal…</p></div></div>;
}
