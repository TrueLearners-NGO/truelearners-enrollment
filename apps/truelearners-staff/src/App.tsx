import { useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, CheckSquare, ClipboardList, FileUp, GraduationCap, LoaderCircle, Mail, MessageSquareText, UsersRound, History, Settings2, UserRoundCog } from 'lucide-react';
import { useAuth } from 'zitejs/auth';
import { getStaffData, getStaffUsers, recordStaffAccess, type GetStaffDataOutputType, type GetStaffUsersOutputType } from 'zitejs/api';
import { Toaster } from '@project/components/ui/sonner';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { RegistrationsView } from './components/RegistrationsView';
import { StudentsView } from './components/StudentsView';
import { AttendanceView } from './components/AttendanceView';
import { CoursesView } from './components/CoursesView';
import { CsvImportView } from './components/CsvImportView';
import { EmailTemplateView } from './components/EmailTemplateView';
import { CommunicationView } from './components/CommunicationView';
import { AuditView } from './components/AuditView';
import { MoodleSetupView } from './components/MoodleSetupView';
import { EnrollmentAccessView } from './components/EnrollmentAccessView';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
type Page = 'registrations' | 'students' | 'attendance' | 'courses' | 'import' | 'email' | 'communications' | 'audit' | 'moodle' | 'familyAccess';
const nav: { id: Page; label: string; icon: typeof ClipboardList; adminOnly?: boolean }[] = [
  { id: 'registrations', label: 'Registrations', icon: ClipboardList }, { id: 'students', label: 'Students & LMS', icon: UsersRound },
  { id: 'attendance', label: 'Attendance', icon: CheckSquare }, { id: 'courses', label: 'Courses', icon: BookOpen },
  { id: 'import', label: 'Import CSV', icon: FileUp }, { id: 'email', label: 'Email template', icon: Mail },
  { id: 'communications', label: 'Communications', icon: MessageSquareText }, { id: 'familyAccess', label: 'Family access', icon: UserRoundCog, adminOnly: true }, { id: 'audit', label: 'Audit history', icon: History, adminOnly: true }, { id: 'moodle', label: 'Moodle setup', icon: Settings2, adminOnly: true },
];

export default function App() {
  const { user, isLoading } = useAuth();
  const [page, setPage] = useState<Page>('registrations');
  const [data, setData] = useState<GetStaffDataOutputType | null>(null);
  const [staffUsers, setStaffUsers] = useState<GetStaffUsersOutputType['users']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const accessRecorded = useRef(false);
  const refresh = () => setRefreshKey(key => key + 1);
  useEffect(() => {
    if (!user || isLoading || accessRecorded.current) return;
    accessRecorded.current = true;
    recordStaffAccess({}).catch(error => console.error('Could not record staff access', error));
  }, [user, isLoading]);
  useEffect(() => {
    if (!user || isLoading) return;
    setLoading(true); setError('');
    Promise.all([getStaffData({}), getStaffUsers({})]).then(([dashboard, team]) => { setData(dashboard); setStaffUsers(team.users); })
      .catch(err => { const message = err instanceof Error ? err.message : 'Could not load registrations.'; setError(message); toast.error(message); })
      .finally(() => setLoading(false));
  }, [user, isLoading, refreshKey]);
  if (isLoading) return <LoadingScreen/>;
  if (!user) return <AccessMessage text="Sign in with your TrueLearners staff account to continue."/>;
  if (!user.email.toLowerCase().endsWith('@truelearners.org')) return <AccessMessage text="This private dashboard is only for @truelearners.org staff. Please sign in with your work account."/>;
  const isAdmin = user.email.toLowerCase() === 'admin@truelearners.org';
  const visibleNav = nav.filter(item => !item.adminOnly || isAdmin);
  const current = visibleNav.find(item => item.id === page) ?? visibleNav[0];
  return <div className="staff-shell min-h-screen w-full bg-background text-foreground"><Toaster/><aside className="staff-sidebar"><div className="sidebar-brand"><img src={LOGO} alt="TrueLearners"/><span>STUDENT INFORMATION SYSTEM</span></div><nav aria-label="Staff tools" className="space-y-1">{visibleNav.map(item => { const Icon = item.icon; return <button key={item.id} type="button" onClick={() => setPage(item.id)} className={`nav-item ${page === item.id ? 'nav-item-active' : ''}`}><Icon className="h-4 w-4"/><span>{item.label}</span></button>; })}</nav><div className="sidebar-user"><div className="user-avatar">{user.firstName?.[0] ?? user.email[0].toUpperCase()}</div><div className="min-w-0"><p className="truncate text-sm font-bold">{user.firstName || user.email.split('@')[0]}</p><p className="truncate text-xs opacity-70">{user.email}</p></div></div></aside>
    <main className="staff-main"><header className="staff-topbar"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-primary">TrueLearners · SIS</p><h1 className="mt-1 text-2xl font-bold">{current.label}</h1></div><div className="flex items-center gap-3"><span className="hidden rounded-full border bg-card px-3 py-1.5 text-xs font-semibold sm:inline-flex">{isAdmin ? 'Admin access' : 'Staff access'}</span><Button variant="outline" size="sm" onClick={refresh}><BarChart3 className="mr-2 h-4 w-4"/>Refresh data</Button></div></header>
      <div className="staff-content">{loading && !data ? <LoadingScreen/> : error && !data ? <div className="rounded-xl border bg-card p-6" role="alert">{error}</div> : data ? <>
        {page === 'registrations' && <RegistrationsView data={data} onRefresh={refresh}/>}
        {page === 'students' && <StudentsView data={data} onRefresh={refresh}/>}
        {page === 'attendance' && <AttendanceView data={data} currentUserId={user.id} isAdmin={isAdmin}/>}
        {page === 'courses' && <CoursesView courses={data.courses} staffUsers={staffUsers} isAdmin={isAdmin} onRefresh={refresh}/>}
        {page === 'import' && <CsvImportView courses={data.courses} onRefresh={refresh}/>}
        {page === 'email' && <EmailTemplateView/>}
        {page === 'communications' && <CommunicationView data={data}/>}
        {page === 'audit' && isAdmin && <AuditView/>}
        {page === 'moodle' && isAdmin && <MoodleSetupView/>}
        {page === 'familyAccess' && isAdmin && <EnrollmentAccessView/>}
      </> : null}</div>
    </main></div>;
}
function LoadingScreen() { return <div className="grid min-h-[55vh] place-items-center text-muted-foreground"><div className="text-center"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p className="font-semibold">Loading TrueLearners…</p></div></div>; }
function AccessMessage({ text }: { text: string }) { return <div className="grid min-h-screen place-items-center bg-background p-6"><div className="max-w-md rounded-2xl border bg-card p-8 text-center shadow-lg"><GraduationCap className="mx-auto h-10 w-10 text-primary"/><h1 className="mt-4 text-2xl font-bold">Staff access only</h1><p className="mt-2 text-muted-foreground">{text}</p></div></div>; }
