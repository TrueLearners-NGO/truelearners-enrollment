import { useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, CheckSquare, ClipboardList, FileUp, GraduationCap, LoaderCircle, LogOut, Mail, MessageSquareText, Settings2, UserRoundCog, History, UsersRound } from 'lucide-react';
import { getStaffData, getStaffRoles, recordStaffAccess, type GetStaffDataOutputType, type GetStaffRolesOutputType } from './lib/staffApi';
import { useEntraAuth } from './lib/entraClient';
import { Toaster } from '@project/components/ui/sonner';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { RegistrationsView } from './components/RegistrationsView';
import { StudentsView } from './components/StudentsView';
import { AttendanceView } from './components/AttendanceView';
import { CoursesView } from './components/CoursesView';
import { CsvImportView } from './components/CsvImportView';
import { EmailTemplateView } from './components/EmailTemplateView';
import { CommunicationView } from './components/CommunicationView';
import { ParentInbox } from './components/ParentInbox';
import { AuditView } from './components/AuditView';
import { MoodleSetupView } from './components/MoodleSetupView';
import { EnrollmentAccessView } from './components/EnrollmentAccessView';
import { UsersRolesView } from './components/UsersRolesView';
import { EntraPopupRelay, EntraRedirectBridge } from './components/EntraAuthPages';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
type Page = 'registrations' | 'students' | 'attendance' | 'courses' | 'import' | 'email' | 'communications' | 'audit' | 'moodle' | 'familyAccess' | 'users';
type StaffUser = GetStaffRolesOutputType['users'][number];
const nav: { id: Page; label: string; icon: typeof ClipboardList }[] = [
  { id: 'registrations', label: 'Registrations', icon: ClipboardList }, { id: 'students', label: 'Students & LMS', icon: UsersRound },
  { id: 'attendance', label: 'Attendance', icon: CheckSquare }, { id: 'courses', label: 'Courses', icon: BookOpen },
  { id: 'import', label: 'Import CSV', icon: FileUp }, { id: 'email', label: 'Email template', icon: Mail },
  { id: 'communications', label: 'Communications', icon: MessageSquareText }, { id: 'familyAccess', label: 'Family access', icon: UserRoundCog },
  { id: 'users', label: 'Users & Roles', icon: UsersRound }, { id: 'audit', label: 'Audit history', icon: History }, { id: 'moodle', label: 'Moodle setup', icon: Settings2 },
];

export default function App() {
  const path = window.location.pathname;
  if (path.endsWith('/redirect.html')) return <EntraRedirectBridge/>;
  if (path.endsWith('/popup-relay.html')) return <EntraPopupRelay/>;
  return <StaffPortal/>;
}

function StaffPortal() {
  const { user, isLoading: authLoading, isBusy: authBusy, login, loginOkta, logout } = useEntraAuth();
  const [page, setPage] = useState<Page>('registrations');
  const [data, setData] = useState<GetStaffDataOutputType | null>(null);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const accessRecorded = useRef('');
  const refresh = () => setRefreshKey(key => key + 1);
  useEffect(() => { if (!user) { setData(null); setStaffUsers([]); setError(''); accessRecorded.current = ''; } }, [user]);
  useEffect(() => {
    if (!user || authLoading) return;
    setLoading(true); setError('');
    getStaffData({}).then(async dashboard => {
      setData(dashboard);
      setPage(dashboard.access.role === 'Admin' ? 'registrations' : 'attendance');
      if (dashboard.access.role === 'Admin') {
        const roles = await getStaffRoles({});
        setStaffUsers(roles.users);
      } else setStaffUsers([]);
      if (accessRecorded.current !== user.email) {
        accessRecorded.current = user.email;
        void recordStaffAccess({}).catch(err => console.error('Could not record staff access', err));
      }
    }).catch(err => { setError(err instanceof Error ? err.message : 'Could not load the staff portal.'); })
      .finally(() => setLoading(false));
  }, [user, authLoading, refreshKey]);
  if (authLoading) return <LoadingScreen/>;
  if (!user) return <SignIn onLogin={login} onLoginOkta={loginOkta} busy={authBusy}/>;
  if (loading && !data) return <LoadingScreen/>;
  if (error && !data) return <AccessMessage text={error} onLogout={logout} busy={authBusy}/>;
  if (!data) return <AccessMessage text="Your account could not be verified for this staff portal." onLogout={logout} busy={authBusy}/>;
  const isAdmin = data.access.role === 'Admin';
  const visibleNav = isAdmin ? nav : nav.filter(item => item.id === 'attendance' || item.id === 'communications');
  const current = visibleNav.find(item => item.id === page) ?? visibleNav[0];
  return <div className="staff-shell min-h-screen w-full bg-background text-foreground"><Toaster/><aside className="staff-sidebar"><div className="sidebar-brand"><img src={LOGO} alt="TrueLearners"/><span>STUDENT INFORMATION SYSTEM</span></div><nav aria-label="Staff tools" className="space-y-1">{visibleNav.map(item => { const Icon = item.icon; return <button key={item.id} type="button" onClick={() => setPage(item.id)} className={`nav-item ${page === item.id ? 'nav-item-active' : ''}`}><Icon className="h-4 w-4"/><span>{item.label}</span></button>; })}</nav><div className="sidebar-user"><div className="user-avatar">{user.name[0]?.toUpperCase() ?? user.email[0].toUpperCase()}</div><div className="min-w-0"><p className="truncate text-sm font-bold">{user.name || user.email.split('@')[0]}</p><p className="truncate text-xs opacity-70">{user.email}</p></div></div></aside>
    <main className="staff-main"><header className="staff-topbar"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-primary">TrueLearners · SIS</p><h1 className="mt-1 text-2xl font-bold">{current.label}</h1></div><div className="flex items-center gap-3"><span className="hidden rounded-full border bg-card px-3 py-1.5 text-xs font-semibold sm:inline-flex">{isAdmin ? 'Admin access' : 'Teacher access'}</span><Button variant="outline" size="sm" onClick={refresh}><BarChart3 className="mr-2 h-4 w-4"/>Refresh data</Button><Button variant="ghost" size="sm" onClick={() => void logout()} disabled={authBusy} aria-label="Sign out"><LogOut className="mr-2 h-4 w-4"/>Sign out</Button></div></header>
      <div className="staff-content">{loading && !data ? <LoadingScreen/> : error && !data ? <div className="rounded-xl border bg-card p-6" role="alert">{error}</div> : <>
        {page === 'registrations' && isAdmin && <RegistrationsView data={data} onRefresh={refresh}/>}
        {page === 'students' && isAdmin && <StudentsView data={data} onRefresh={refresh}/>}
        {page === 'attendance' && <AttendanceView data={data} isAdmin={isAdmin} assignedCourseIds={data.access.assignedCourseIds}/>}
        {page === 'courses' && isAdmin && <CoursesView courses={data.courses} staffUsers={staffUsers} isAdmin={isAdmin} onRefresh={refresh}/>}
        {page === 'import' && isAdmin && <CsvImportView courses={data.courses} onRefresh={refresh}/>}
        {page === 'email' && isAdmin && <EmailTemplateView/>}
        {page === 'communications' && isAdmin && <CommunicationView data={data}/>}{page === 'communications' && !isAdmin && <ParentInbox onBack={() => setPage('attendance')}/>}
        {page === 'audit' && isAdmin && <AuditView/>}
        {page === 'moodle' && isAdmin && <MoodleSetupView/>}
        {page === 'familyAccess' && isAdmin && <EnrollmentAccessView/>}
        {page === 'users' && isAdmin && <UsersRolesView users={staffUsers} courses={data.courses} onRefresh={refresh}/>}
      </>}</div>
    </main></div>;
}
function LoadingScreen() { return <div className="grid min-h-[55vh] place-items-center text-muted-foreground"><div className="text-center"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p className="font-semibold">Loading TrueLearners…</p></div></div>; }
function SignIn({ onLogin, onLoginOkta, busy }: { onLogin: (email: string) => Promise<unknown>; onLoginOkta: (email: string) => Promise<unknown>; busy: boolean }) {
  const [email, setEmail] = useState(''); const [error, setError] = useState('');
  const submit = async (event: React.FormEvent) => { event.preventDefault(); setError(''); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter your work email address.'); return; } try { await onLogin(email); } catch (err) { setError(err instanceof Error ? err.message : 'Microsoft sign-in could not start.'); } };
  return <main className="grid min-h-screen place-items-center bg-background p-5"><Toaster/><form onSubmit={submit} className="w-full max-w-md rounded-3xl border bg-card p-7 shadow-xl sm:p-9"><img src={LOGO} alt="TrueLearners" className="mx-auto mb-5 w-48 rounded-xl"/><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-secondary"><GraduationCap className="h-6 w-6"/></div><h1 className="mt-4 text-center text-2xl font-extrabold">Staff portal</h1><p className="mt-1 text-center text-sm text-muted-foreground">Sign in with your TrueLearners Microsoft or Okta work account.</p><div className="mt-6 space-y-2"><Label htmlFor="staff-email">Work email</Label><Input id="staff-email" type="email" autoComplete="username" inputMode="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@truelearners.org" required/></div>{error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}<Button className="mt-5 w-full" type="submit" disabled={busy}>{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Connecting to Microsoft…</> : 'Continue with Microsoft'}</Button><Button className="mt-2 w-full" type="button" variant="outline" disabled={busy} onClick={() => { setError(''); if (!email.includes('@') || !email.includes('.')) { setError('Enter your work email address.'); return; } void onLoginOkta(email).catch(err => setError(err instanceof Error ? err.message : 'Okta sign-in could not start.')); }}>Continue with Okta</Button><p className="mt-4 text-center text-xs text-muted-foreground">Okta access requires an active SCIM-provisioned staff record. Microsoft sign-in remains available.</p></form></main>;
}
function AccessMessage({ text, onLogout, busy }: { text: string; onLogout: () => Promise<void>; busy: boolean }) { return <div className="grid min-h-screen place-items-center bg-background p-6"><div className="max-w-md rounded-2xl border bg-card p-8 text-center shadow-lg"><GraduationCap className="mx-auto h-10 w-10 text-primary"/><h1 className="mt-4 text-2xl font-bold">Staff access only</h1><p className="mt-2 text-muted-foreground">{text}</p><Button className="mt-5" variant="outline" onClick={() => void onLogout()} disabled={busy}><LogOut className="mr-2 h-4 w-4"/>Sign out</Button></div></div>; }
