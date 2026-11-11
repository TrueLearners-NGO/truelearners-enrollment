import { BookOpen, LockKeyhole, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import type { Course } from '../lib/courses';
import { eligibleCourses, french2Message, gradeOptions } from '../lib/courses';

export type LearnerDraft = { firstName: string; lastName: string; email: string; grade: string; courseId: string };
type Props = { index: number; value: LearnerDraft; courses: Course[]; onChange: (value: LearnerDraft) => void; onRemove: () => void; canRemove: boolean; showErrors: boolean };

export function LearnerCard({ index, value, courses, onChange, onRemove, canRemove, showErrors }: Props) {
  const available = eligibleCourses(value.grade, courses);
  const eligibleIds = new Set(available.map(course => course.id));
  const update = (patch: Partial<LearnerDraft>) => onChange({ ...value, ...patch });
  const missingGrade = showErrors && !value.grade;
  const missingCourse = showErrors && (!value.courseId || !eligibleIds.has(value.courseId));
  const invalidEmail = showErrors && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email.trim());
  return <section className="learner-card rounded-2xl border bg-card p-5 sm:p-6" aria-labelledby={`learner-${index}-title`}>
    <header className="mb-5 flex items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="number-badge">{index + 1}</span><div><h3 id={`learner-${index}-title`} className="text-lg font-bold">Learner {index + 1}</h3><p className="text-sm text-muted-foreground">Their course choices are based on their grade</p></div></div>{canRemove && <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove learner ${index + 1}`}><Trash2 className="mr-2 h-4 w-4"/>Remove</Button>}</header>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><Label htmlFor={`first-${index}`}>First name <span aria-hidden="true">*</span></Label><Input id={`first-${index}`} required autoComplete="given-name" value={value.firstName} onChange={e => update({ firstName: e.target.value })} aria-invalid={showErrors && !value.firstName.trim() || undefined} aria-describedby={showErrors && !value.firstName.trim() ? `first-error-${index}` : undefined}/>{showErrors && !value.firstName.trim() && <p id={`first-error-${index}`} className="field-error">Enter the learner’s first name.</p>}</div>
      <div><Label htmlFor={`last-${index}`}>Last name <span aria-hidden="true">*</span></Label><Input id={`last-${index}`} required autoComplete="family-name" value={value.lastName} onChange={e => update({ lastName: e.target.value })} aria-invalid={showErrors && !value.lastName.trim() || undefined} aria-describedby={showErrors && !value.lastName.trim() ? `last-error-${index}` : undefined}/>{showErrors && !value.lastName.trim() && <p id={`last-error-${index}`} className="field-error">Enter the learner’s last name.</p>}</div>
    </div>
    <div className="mt-4"><Label htmlFor={`learner-email-${index}`}>Learner email <span aria-hidden="true">*</span></Label><Input id={`learner-email-${index}`} required type="email" inputMode="email" autoComplete="email" value={value.email} onChange={e => update({ email: e.target.value })} aria-invalid={invalidEmail || undefined} aria-describedby={`learner-email-hint-${index}${invalidEmail ? ` learner-email-error-${index}` : ''}`}/><p id={`learner-email-hint-${index}`} className="mt-1 text-xs text-muted-foreground">This is the Moodle username. It may be the same as the parent email, but each learner needs a unique email.</p>{invalidEmail && <p id={`learner-email-error-${index}`} className="field-error">Enter a valid email address for this learner.</p>}</div>
    <div className="mt-4"><Label htmlFor={`grade-${index}`}>Current grade <span aria-hidden="true">*</span></Label><Select value={value.grade} onValueChange={grade => update({ grade, courseId: eligibleCourses(grade, courses).some(c => c.id === value.courseId) ? value.courseId : '' })}><SelectTrigger id={`grade-${index}`} aria-required="true" aria-invalid={missingGrade || undefined}><SelectValue placeholder="Choose a grade"/></SelectTrigger><SelectContent>{gradeOptions.map(grade => <SelectItem key={grade} value={grade}>{grade}</SelectItem>)}</SelectContent></Select>{missingGrade && <p className="field-error">Choose the learner’s current grade.</p>}</div>
    <fieldset className="mt-5 space-y-3" aria-describedby={missingCourse ? `course-error-${index}` : undefined}><legend className="mb-3 font-semibold">Choose a course <span aria-hidden="true">*</span></legend>{courses.filter(c => c.availability === 'Open').map(course => {
      const eligible = eligibleIds.has(course.id);
      const selected = value.courseId === course.id && eligible;
      return <label key={course.id} className={`course-choice ${selected ? 'course-choice-selected' : ''} ${!eligible ? 'course-choice-disabled' : ''}`} aria-disabled={!eligible}>
        <input type="radio" name={`course-${index}`} value={course.id} checked={selected} disabled={!eligible} onChange={() => update({ courseId: course.id })} className="h-4 w-4 accent-primary"/>
        <span className="min-w-0 flex-1"><span className="block font-semibold">{course.courseName}</span><span className="block text-sm text-muted-foreground">Available from Grade {course.minimumGrade}</span></span><BookOpen className="h-5 w-5 shrink-0 text-primary"/>
      </label>;
    })}
    <div className="course-choice course-choice-unavailable" aria-disabled="true"><LockKeyhole className="h-5 w-5 shrink-0"/><div><p className="font-semibold">French 2 <span className="font-normal">· On demand only</span></p><p className="mt-1 text-sm">{french2Message}</p></div></div>
    {missingCourse && available.length > 0 && <p id={`course-error-${index}`} className="field-error">Choose one of the available courses for this learner.</p>}
    {!value.grade && <p className="text-sm text-muted-foreground">Choose a grade to see which courses are available.</p>}
    {value.grade && available.length === 0 && <div className="availability-note" role="status"><strong>No available courses yet.</strong><p>{value.firstName.trim() || 'This learner'}’s grade level ({value.grade}) doesn’t currently match an available course. Intro to French begins at Grade 3.</p><Button type="button" variant="outline" size="sm" onClick={() => document.getElementById(`grade-${index}`)?.focus()}>Update learner details</Button></div>}
    {missingCourse && available.length === 0 && <p id={`course-error-${index}`} className="field-error">This learner needs an eligible course to continue.</p>}
    </fieldset>
  </section>;
}
