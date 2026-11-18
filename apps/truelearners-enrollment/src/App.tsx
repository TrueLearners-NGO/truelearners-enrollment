import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useAuth, loginWithRedirect } from 'zitejs/auth';
import { getSavedFamily } from 'zitejs/api';
import { toast } from 'sonner';
import { EnrollmentFlow } from './components/EnrollmentFlow';
import FamilyDashboard from './components/FamilyDashboard';
import { RemoteAgreementPage } from './components/RemoteAgreementPage';

export default function App() {
  const agreementToken = new URLSearchParams(window.location.search).get('agreementToken');
  if (agreementToken) return <RemoteAgreementPage token={agreementToken}/>;
  return <FamilyApp/>;
}

function FamilyApp() {
  const { user, isLoading } = useAuth();
  const shouldStartSignIn = new URLSearchParams(window.location.search).get('startSignIn') === '1';
  const [familyState, setFamilyState] = useState<'checking' | 'new' | 'family'>('checking');
  const [enrolling, setEnrolling] = useState(false);
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem('tl-parent-session') ?? '');

  useEffect(() => {
    if (!shouldStartSignIn || isLoading) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('startSignIn');
    window.history.replaceState({}, '', cleanUrl);
    if (!user) loginWithRedirect();
  }, [shouldStartSignIn, isLoading, user]);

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
  if (user && (enrolling || familyState === 'new')) {
    return <EnrollmentFlow onCompleted={() => { setEnrolling(false); setFamilyState('family'); }} onCancel={familyState === 'family' ? () => setEnrolling(false) : undefined}/>;
  }
  const startEnrollment = () => {
    if (!user) {
      toast.error('Sign in with Google or email first to connect this family to an account.');
      loginWithRedirect();
      return;
    }
    setEnrolling(true);
  };
  return <FamilyDashboard key={`${user?.id ?? 'moodle'}-${sessionToken}`} onEnroll={startEnrollment}/>;
}

function LoadingScreen() {
  return <div className="grid min-h-screen place-items-center bg-background text-muted-foreground"><div className="text-center"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p className="font-semibold">Loading your family portal…</p></div></div>;
}
