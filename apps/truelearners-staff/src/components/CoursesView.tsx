import { useState } from 'react';
import { Plus, Save, X } from 'lucide-react';
import { saveCourse, type GetStaffDataOutputType, type GetStaffRolesOutputType } from '../lib/staffApi';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { Textarea } from '@project/components/ui/textarea';
import { toast } from 'sonner';

type Course = GetStaffDataOutputType['courses'][number];
type StaffUser = GetStaffRolesOutputType['users'][number];
type Draft = { id?: string; courseName: string; minimumGrade: string; enrollmentKey: string; moodleCourseId: string; availability: 'Open'|'On demand'|'Hidden'; unavailableMessage: string; description: string; sortOrder: number };
const empty: Draft = { courseName:'', minimumGrade:'3', enrollmentKey:'', moodleCourseId:'', availability:'Open', unavailableMessage:'', description:'', sortOrder:99 };

export function CoursesView({ courses, staffUsers, isAdmin, onRefresh }: { courses: Course[]; staffUsers: StaffUser[]; isAdmin: boolean; onRefresh: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null); const [saving, setSaving] = useState(false);
  const edit = (course?: Course) => setDraft(course ? { id:course.id, courseName:course.courseName ?? '', minimumGrade:String(course.minimumGrade ?? 0), enrollmentKey:course.enrollmentKey ?? '', moodleCourseId:course.moodleCourseId == null ? '' : String(course.moodleCourseId), availability:course.availability === 'Hidden' ? 'Hidden' : course.availability === 'On demand' ? 'On demand' : 'Open', unavailableMessage:course.unavailableMessage ?? '', description:course.description ?? '', sortOrder:course.sortOrder ?? 99 } : { ...empty });
  const submit = async () => {
    if (!draft) return;
    if (draft.moodleCourseId && (!/^\d+$/.test(draft.moodleCourseId) || Number(draft.moodleCourseId) <= 0)) { toast.error('Enter a positive numeric Moodle course ID.'); return; }
    setSaving(true);
    try {
      await saveCourse({ id:draft.id, courseName:draft.courseName, minimumGrade:Number(draft.minimumGrade), enrollmentKey:draft.enrollmentKey, moodleCourseId:draft.moodleCourseId ? Number(draft.moodleCourseId) : null, availability:draft.availability, unavailableMessage:draft.unavailableMessage, description:draft.description, sortOrder:draft.sortOrder });
      toast.success('Course saved. New settings are available to the enrollment form.'); setDraft(null); onRefresh();
    } catch(e) { toast.error(e instanceof Error ? e.message : 'Could not save this course.'); } finally { setSaving(false); }
  };
  return <div className="space-y-5"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><h2 className="text-xl font-extrabold">Course catalog</h2><p className="text-sm text-muted-foreground">Moodle course IDs control automatic account enrollment; the existing enrollment key is used only when Moodle setup fails.</p></div><Button onClick={() => edit()}><Plus className="mr-2 h-4 w-4"/>Add course</Button></div>
    <div className="table-wrap"><table className="staff-table"><thead><tr><th>Course</th><th>Minimum grade</th><th>Fallback key</th><th>Moodle course ID</th><th>Availability</th><th>Teachers</th><th>Students</th><th></th></tr></thead><tbody>{courses.map(course => <tr key={course.id}><td className="font-bold">{course.courseName}</td><td>{course.minimumGrade === 0 ? 'Any grade' : `Grade ${course.minimumGrade}`}</td><td className="font-mono">{course.enrollmentKey || '—'}</td><td className="font-mono">{course.moodleCourseId ?? 'Not set'}</td><td><span className="status-pill">{course.availability}</span></td><td>{staffUsers.filter(user => user.role === 'Teacher' && user.accessStatus === 'Active' && user.courseIds.includes(course.id)).map(user => user.email).join(', ') || '—'}</td><td>{coursesStudentCount(course.learners)}</td><td><Button variant="ghost" size="sm" onClick={() => edit(course)}>Edit</Button></td></tr>)}</tbody></table></div>
    {draft && <div className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/40 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setDraft(null); }}><section className="w-full max-w-2xl rounded-2xl border bg-card p-5 shadow-xl sm:p-7" role="dialog" aria-modal="true" aria-labelledby="course-editor-title"><div className="mb-5 flex items-center justify-between"><div><h3 id="course-editor-title" className="text-xl font-extrabold">{draft.id ? 'Edit course' : 'Add a course'}</h3><p className="text-sm text-muted-foreground">The family form displays Open courses to eligible learners.</p></div><Button variant="ghost" size="icon" onClick={() => setDraft(null)} aria-label="Close"><X className="h-4 w-4"/></Button></div>
      <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="course-name">Course name</Label><Input id="course-name" value={draft.courseName} onChange={e => setDraft({...draft,courseName:e.target.value})}/></div><div><Label htmlFor="min-grade">Minimum grade (0 = any)</Label><Input id="min-grade" type="number" min="0" max="12" value={draft.minimumGrade} onChange={e => setDraft({...draft,minimumGrade:e.target.value})}/></div>
        <div><Label htmlFor="course-key">Enrollment key (fallback only)</Label><Input id="course-key" value={draft.enrollmentKey} onChange={e => setDraft({...draft,enrollmentKey:e.target.value})} disabled={['intro to french','french 1','french 2'].includes(draft.courseName.trim().toLowerCase())}/><p className="mt-1 text-xs text-muted-foreground">{draft.courseName.toLowerCase()==='intro to french'?'Fixed key: itfTL.':draft.courseName.toLowerCase()==='french 1'?'Fixed key: FR1TL.':draft.courseName.toLowerCase()==='french 2'?'French 2 is always on demand and has no direct key.':'Required for Open courses; sent only if Moodle provisioning is unavailable.'}</p></div>
        <div><Label htmlFor="moodle-course-id">Moodle course ID {isAdmin ? '' : '(admin only)'}</Label><Input id="moodle-course-id" type="number" min="1" step="1" inputMode="numeric" value={draft.moodleCourseId} onChange={e => setDraft({...draft,moodleCourseId:e.target.value})} disabled={!isAdmin}/><p className="mt-1 text-xs text-muted-foreground">Enter the numeric ID from the Moodle course URL. Only the administrator can change it.</p></div>
        <div><Label>Availability</Label><Select value={draft.availability} onValueChange={v => setDraft({...draft,availability:v as Draft['availability']})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="Open">Open</SelectItem><SelectItem value="On demand">On demand</SelectItem><SelectItem value="Hidden">Hidden</SelectItem></SelectContent></Select></div>
        <div><Label htmlFor="sort-order">Sort order</Label><Input id="sort-order" type="number" value={draft.sortOrder} onChange={e => setDraft({...draft,sortOrder:Number(e.target.value)})}/></div>
        <div className="sm:col-span-2"><Label htmlFor="course-description">Description</Label><Textarea id="course-description" value={draft.description} onChange={e => setDraft({...draft,description:e.target.value})}/></div>
        <div className="sm:col-span-2"><Label htmlFor="unavailable-message">Unavailable message</Label><Textarea id="unavailable-message" value={draft.unavailableMessage} onChange={e => setDraft({...draft,unavailableMessage:e.target.value})}/></div>
        <div className="sm:col-span-2"><Label>Teacher assignments</Label><p className="mt-1 text-sm text-muted-foreground">Assign teachers and their courses from the Users &amp; Roles tab.</p></div>
      </div><div className="mt-6 flex justify-end gap-2"><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button onClick={submit} disabled={saving}>{saving ? 'Saving…' : <><Save className="mr-2 h-4 w-4"/>Save course</>}</Button></div></section></div>}
  </div>;
}
function coursesStudentCount(linkedLearners?: string | string[]) { return Array.isArray(linkedLearners) ? linkedLearners.length : linkedLearners ? 1 : '—'; }
