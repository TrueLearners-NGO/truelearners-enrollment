import { useState } from 'react';
import { BookOpen, CalendarDays, ExternalLink, MessageSquareText, UsersRound } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import type { GetFamilyDataOutputType } from 'zitejs/api';

type Data = GetFamilyDataOutputType;
type Student = Data['students'][number];
const ids = (value?: string | string[]) => Array.isArray(value) ? value : value ? [value] : [];
const moodleUrl = 'https://truelearners.org';

export function FamilyHome({ data, onSelect, onEnroll, onMessages }: { data: Data; onSelect: (student: Student) => void; onEnroll: () => void; onMessages: () => void }) {
  const [announcement, setAnnouncement] = useState<Data['announcements'][number] | null>(null);
  const activeCourses = [...new Set(data.students.flatMap(student => ids(student.course)))].length;
  const unread = data.conversations.filter(row => row.unreadByParent).length;
  return <div className="space-y-7">
    <header className="portal-welcome flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-muted-foreground">Your family</p><h1 className="mt-1 text-3xl font-extrabold">Welcome back, {data.family.guardianName.split(' ')[0] || 'there'}!</h1><p className="mt-2 text-muted-foreground">Here’s what’s happening with your family at TrueLearners.</p></div><Button className="bg-accent text-accent-foreground hover:bg-accent/90" onClick={onEnroll}>Enroll another student</Button></header>
    <div className="grid gap-3 sm:grid-cols-3"><Stat icon={<UsersRound/>} value={data.students.length} label="Students"/><Stat icon={<BookOpen/>} value={activeCourses} label="Active courses"/><Stat icon={<MessageSquareText/>} value={unread} label="Unread replies"/></div>
    <section><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Your students</h2><a className="inline-flex items-center gap-1 text-sm font-semibold text-foreground underline-offset-4 hover:underline" href={moodleUrl} target="_blank" rel="noreferrer">Open Moodle <ExternalLink className="h-3.5 w-3.5"/></a></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{data.students.map(student => <StudentCard key={student.id} student={student} data={data} onSelect={() => onSelect(student)}/>)}</div></section>
    <div className="grid gap-5 xl:grid-cols-[1.35fr_.65fr]"><Announcements items={data.announcements} onSelect={setAnnouncement}/><QuickActions onEnroll={onEnroll} onMessages={onMessages}/></div>
    <RecentMessages data={data} onOpen={onMessages}/>
    <Sheet open={Boolean(announcement)} onOpenChange={open => !open && setAnnouncement(null)}><SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl"><SheetHeader><SheetTitle>{announcement?.subject}</SheetTitle></SheetHeader><p className="mt-6 whitespace-pre-wrap text-sm leading-7">{announcement?.body}</p><p className="mt-6 border-t pt-4 text-xs text-muted-foreground">{announcement?.sentAt ? new Date(announcement.sentAt).toLocaleDateString() : ''}</p></SheetContent></Sheet>
  </div>;
}
function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) { return <div className="portal-stat flex items-center gap-3 rounded-xl border bg-card p-4"><span className="text-foreground">{icon}</span><div><p className="text-xl font-extrabold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div></div>; }
function StudentCard({ student, data, onSelect }: { student: Student; data: Data; onSelect: () => void }) {
  const records = data.attendance.filter(row => row.learnerId === student.id);
  const marked = records.filter(row => ['Present','Late','Absent','Excused'].includes(row.status));
  const present = records.filter(row => row.status === 'Present' || row.status === 'Late').length;
  const attendance = marked.length ? `${Math.round(present / marked.length * 100)}% · ${marked.length} classes` : 'No records yet';
  return <article className="portal-student-card rounded-xl border bg-card p-5 shadow-sm"><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground"><BookOpen className="h-5 w-5"/></span><div className="min-w-0"><h3 className="truncate font-bold">{student.learnerName}</h3><p className="text-sm text-muted-foreground">{student.grade || 'Grade not set'} · {student.courseNames.length} course{student.courseNames.length === 1 ? '' : 's'}</p></div></div><div className="mt-4 flex flex-wrap gap-2">{student.courseNames.map((course, index) => <span key={`${course}-${index}`} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{course}</span>)}</div><div className="mt-4 flex items-center justify-between border-t pt-3 text-sm"><span className="text-muted-foreground">Attendance</span><span className="font-semibold">{attendance}</span></div><Button variant="outline" className="mt-4 w-full" onClick={onSelect}>View student profile</Button></article>;
}
function Announcements({ items, onSelect }: { items: Data['announcements']; onSelect: (item: Data['announcements'][number]) => void }) {
  return <section className="portal-panel rounded-xl border bg-card p-5"><div className="mb-3 flex items-center gap-2"><CalendarDays className="h-4 w-4"/><h2 className="font-bold">Announcements</h2></div>{items.length ? <div className="divide-y">{items.slice(0, 4).map(item => <button key={item.id} onClick={() => onSelect(item)} className="block w-full py-3 text-left first:pt-0 last:pb-0"><span className="font-semibold">{item.subject}</span><span className="mt-1 block line-clamp-2 text-sm text-muted-foreground">{item.body}</span><span className="mt-1 block text-xs text-muted-foreground">{item.sentAt ? new Date(item.sentAt).toLocaleDateString() : ''}</span></button>)}</div> : <p className="text-sm text-muted-foreground">There are no announcements for your family right now.</p>}</section>;
}
function QuickActions({ onEnroll, onMessages }: { onEnroll: () => void; onMessages: () => void }) { return <section className="portal-panel rounded-xl border bg-card p-5"><h2 className="mb-3 font-bold">Quick actions</h2><div className="grid gap-2"><Button variant="outline" className="justify-start" onClick={onEnroll}><UsersRound className="mr-2 h-4 w-4"/>Enroll another student</Button><Button variant="outline" className="justify-start" onClick={onMessages}><MessageSquareText className="mr-2 h-4 w-4"/>Open messages</Button><a className="inline-flex min-h-10 items-center rounded-md border px-3 text-sm font-medium" href={moodleUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4"/>Go to Moodle</a></div></section>; }
function RecentMessages({ data, onOpen }: { data: Data; onOpen: () => void }) {
  const recent = data.conversations.slice(0, 3);
  return <section className="portal-panel rounded-xl border bg-card p-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-bold">Recent messages</h2><Button variant="ghost" size="sm" onClick={onOpen}>View all</Button></div>{recent.length ? <div className="divide-y">{recent.map(item => <button key={item.id} onClick={onOpen} className="flex w-full items-start gap-3 py-3 text-left first:pt-0 last:pb-0"><span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${item.unreadByParent ? 'bg-primary' : 'bg-muted-foreground/40'}`}/><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.subject}</span><span className="block truncate text-sm text-muted-foreground">{item.replies[item.replies.length - 1]?.reply ?? item.message}</span></span><span className="shrink-0 text-xs text-muted-foreground">{item.lastActivityAt ? new Date(item.lastActivityAt).toLocaleDateString() : ''}</span></button>)}</div> : <p className="text-sm text-muted-foreground">No messages yet. Start a conversation whenever you need help.</p>}</section>;
}
