import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, LoaderCircle, Save } from 'lucide-react';
import { format } from 'date-fns';
import { getAttendanceRoster, saveAttendance, type GetAttendanceRosterOutputType, type GetStaffDataOutputType } from 'zitejs/api';
import { Button } from '@project/components/ui/button';
import { DatePicker } from '@project/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { toast } from 'sonner';

type Mark = '' | 'Present' | 'Absent' | 'Late' | 'Excused';
type Roster = GetAttendanceRosterOutputType['roster'];
type Course = GetStaffDataOutputType['courses'][number];
const teacherIds = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
const today = () => format(new Date(), 'yyyy-MM-dd');

export function AttendanceView({ data, currentUserId, isAdmin }: { data: GetStaffDataOutputType; currentUserId: string; isAdmin: boolean }) {
  const available = useMemo(() => isAdmin ? data.courses : data.courses.filter(c => teacherIds(c.teachers).includes(currentUserId)), [data.courses, isAdmin, currentUserId]);
  const [courseId, setCourseId] = useState(''); const [date, setDate] = useState<Date | undefined>(new Date()); const [roster, setRoster] = useState<Roster>([]); const [marks, setMarks] = useState<Record<string, Mark>>({}); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false);
  useEffect(() => { if (!courseId && available[0]) setCourseId(available[0].id); }, [available, courseId]);
  useEffect(() => {
    if (!courseId || !date) { setRoster([]); return; }
    setLoading(true); getAttendanceRoster({ courseId, date: format(date, 'yyyy-MM-dd') }).then(result => { setRoster(result.roster); setMarks(Object.fromEntries(result.roster.map(row => [row.id, (row.status || '') as Mark]))); }).catch(error => toast.error(error instanceof Error ? error.message : 'Could not load attendance.')).finally(() => setLoading(false));
  }, [courseId, date]);
  const setAll = (status: Mark) => setMarks(Object.fromEntries(roster.map(row => [row.id, status])));
  const save = async () => { if (!courseId || !date) return; setSaving(true); try { const entries = roster.filter(row => marks[row.id]).map(row => ({ learnerId: row.id, status: marks[row.id] as Exclude<Mark, ''> })); const res = await saveAttendance({ courseId, date: format(date, 'yyyy-MM-dd'), entries }); toast.success(`Attendance saved for ${res.saved} learners.`); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save attendance.'); } finally { setSaving(false); } };
  if (!available.length) return <div className="metric-card"><h2 className="text-lg font-extrabold">No classes assigned yet</h2><p className="mt-1 text-sm text-muted-foreground">Ask admin@truelearners.org to assign you to a course. Assigned courses will appear here.</p></div>;
  return <div className="space-y-5"><div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end"><div><h2 className="text-xl font-extrabold">Class attendance</h2><p className="text-sm text-muted-foreground">Your roster is drawn from active course registrations.</p></div>{isAdmin && <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-primary">Admin · all courses</span>}</div><div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><div><label className="mb-1 block text-sm font-semibold">Course</label><Select value={courseId} onValueChange={setCourseId}><SelectTrigger><SelectValue placeholder="Choose a course"/></SelectTrigger><SelectContent>{available.map(c => <SelectItem key={c.id} value={c.id}>{c.courseName}</SelectItem>)}</SelectContent></Select></div><div><label className="mb-1 block text-sm font-semibold">Class date</label><DatePicker value={date} onChange={setDate} placeholder="Pick class date"/></div><div className="flex items-end"><Button type="button" variant="outline" onClick={() => setAll('Present')} disabled={!roster.length}><Check className="mr-2 h-4 w-4"/>Mark all present</Button></div></div>
    <div className="overflow-hidden rounded-2xl border bg-card">{loading ? <div className="p-10 text-center text-muted-foreground"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading class roster…</div> : roster.length ? <div className="divide-y">{roster.map(row => <div key={row.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><p className="font-bold">{row.name}</p><p className="text-sm text-muted-foreground">{row.grade}</p></div><div className="grid grid-cols-2 gap-2 sm:flex">{(['Present','Absent','Late','Excused'] as const).map(status => <button key={status} type="button" aria-pressed={marks[row.id] === status} onClick={() => setMarks(v => ({ ...v, [row.id]: status }))} className={`attendance-mark ${marks[row.id] === status ? 'attendance-mark-active' : ''}`}>{status}</button>)}</div></div>)}</div> : <p className="p-10 text-center text-muted-foreground">No active learners are enrolled in this course yet.</p>}</div><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><p className="text-sm text-muted-foreground">{Object.values(marks).filter(v => v).length} marked · {roster.length - Object.values(marks).filter(v => v).length} unmarked</p><Button onClick={save} disabled={saving || loading || !roster.length}>{saving ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Save className="mr-2 h-4 w-4"/>}{saving ? 'Saving…' : 'Save attendance'}</Button></div></div>;
}
