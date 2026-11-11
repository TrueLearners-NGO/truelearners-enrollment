import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Copy, GraduationCap, Heart, LoaderCircle, Mail, Plus, Sparkles } from 'lucide-react';
import { useAuth, loginWithRedirect } from 'zitejs/auth';
import { getCourses, getSavedFamily, linkSavedFamily, submitEnrollment, type GetCoursesOutputType, type SubmitEnrollmentOutputType } from 'zitejs/api';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Toaster } from '@project/components/ui/sonner';
import { toast } from 'sonner';
import { LearnerCard, type LearnerDraft } from './components/LearnerCard';
import type { Course } from './lib/courses';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-default/widgetid-default/mkGfN3y1ri1bRfoSxw5Anu/pasted-image-1794282609501-x6hbb4qj.png';
type Step = 'family' | 'learners' | 'review' | 'done';
type Draft = { guardianName: string; familyEmail: string; phone: string; learners: LearnerDraft[] };
const initialDraft: Draft = { guardianName: '', familyEmail: '', phone: '', learners: [{ firstName: '', lastName: '', email: '', grade: '', courseId: '' }] };
const freshId = () => globalThis.crypto?.randomUUID?.() ?? `tl-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function readDraft(): Draft { try { const raw = localStorage.getItem('truelearners-enrollment-draft'); if (!raw) return initialDraft; const parsed = JSON.parse(raw); return { ...initialDraft, ...parsed, learners: Array.isArray(parsed.learners) ? parsed.learners.map((learner: Partial<LearnerDraft>) => ({ ...learner, email: learner.email ?? '' })) : initialDraft.learners }; } catch { return initialDraft; } }
function readResult(): SubmitEnrollmentOutputType | null { try { const raw = localStorage.getItem('truelearners-enrollment-result'); return raw ? JSON.parse(raw) : null; } catch { return null; } }

export default function App() {
  const { user, isLoading: authLoading } = useAuth();
  const submissionId = useRef(freshId());
  const profileLoaded = useRef(false);
  const [draft, setDraft] = useState<Draft>(readDraft);
  const [step, setStep] = useState<Step>(() => readResult() ? 'done' : 'family');
  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SubmitEnrollmentOutputType | null>(readResult);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { getCourses({}).then((data: GetCoursesOutputType) => setCourses(data.courses as Course[])).catch(() => setError('We couldn’t load course options. Please refresh and try again.')).finally(() => setLoadingCourses(false)); }, []);
  useEffect(() => { localStorage.setItem('truelearners-enrollment-draft', JSON.stringify(draft)); }, [draft]);
  useEffect(() => {
    const pending = sessionStorage.getItem('truelearners-pending-save');
    if (user && pending) linkSavedFamily({ submissionId: pending }).then(() => { setSaved(true); sessionStorage.removeItem('truelearners-pending-save'); toast.success('Your family details are saved for next year.'); }).catch(err => { sessionStorage.removeItem('truelearners-pending-save'); toast.error(err instanceof Error ? err.message : 'Could not save these details.'); });
  }, [user]);
  useEffect(() => {
    if (!user || step !== 'family' || profileLoaded.current) return;
    profileLoaded.current = true;
    getSavedFamily({}).then(({ family }) => {
      if (!family) return;
      setDraft(current => {
        if (current.guardianName || current.learners.some(row => row.firstName || row.lastName)) return current;
        return { guardianName: family.guardianName, familyEmail: family.familyEmail, phone: family.phone, learners: family.learners.length ? family.learners.map(row => ({ ...row, email: row.email ?? '', courseId: '' })) : initialDraft.learners };
      });
      toast.success('Welcome back! We loaded your family details and updated learner grades for this year.');
    }).catch(() => {});
  }, [user, step]);

  const familyValid = draft.guardianName.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.familyEmail.trim());
  const learnersValid = useMemo(() => draft.learners.length > 0 && new Set(draft.learners.map(l => l.email.trim().toLowerCase())).size === draft.learners.length && draft.learners.every(l => l.firstName.trim() && l.lastName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email.trim()) && l.grade && courses.some(c => c.id === l.courseId && c.availability === 'Open' && Number(l.grade === 'Kindergarten' ? 0 : l.grade.replace('Grade ', '')) >= c.minimumGrade)), [draft.learners, courses]);
  const hasDuplicateLearnerEmails = useMemo(() => { const emails = draft.learners.map(l => l.email.trim().toLowerCase()).filter(Boolean); return new Set(emails).size !== emails.length; }, [draft.learners]);
  const setLearner = (index: number, value: LearnerDraft) => setDraft(d => ({ ...d, learners: d.learners.map((learner, i) => i === index ? value : learner) }));
  const continueFamily = () => { setShowErrors(true); if (!familyValid) { document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); return; } setShowErrors(false); setStep('learners'); };
  const continueLearners = () => { setShowErrors(true); if (!learnersValid) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; } setShowErrors(false); setStep('review'); };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const response = await submitEnrollment({ submissionId: submissionId.current, guardianName: draft.guardianName.trim(), familyEmail: draft.familyEmail.trim(), phone: draft.phone.trim() || undefined, learners: draft.learners.map(l => ({ firstName: l.firstName.trim(), lastName: l.lastName.trim(), email: l.email.trim().toLowerCase(), grade: l.grade, courseId: l.courseId })) });
      setResult(response); localStorage.setItem('truelearners-enrollment-result', JSON.stringify(response)); setStep('done');
    } catch (e) { setError(e instanceof Error ? e.message : 'We couldn’t complete the registration. Your answers are saved—please retry.'); }
    finally { setBusy(false); }
  };
  const startAgain = () => { localStorage.removeItem('truelearners-enrollment-result'); localStorage.removeItem('truelearners-enrollment-draft'); setDraft(initialDraft); setResult(null); submissionId.current = freshId(); profileLoaded.current = false; setStep('family'); setSaved(false); setShowErrors(false); };

  return <div className="min-h-screen bg-background text-foreground"><Toaster/><header className="brand-header"><div className="container mx-auto flex items-center justify-between gap-4 px-4 py-3 sm:px-6"><img src={LOGO} alt="TrueLearners — True learners, brighter futures" className="brand-logo"/><div className="hidden items-center gap-2 text-sm font-medium text-foreground sm:flex"><Heart className="h-4 w-4 text-primary"/>A joyful start to learning</div></div></header>
    <main className="container mx-auto max-w-3xl px-4 pb-12 pt-7 sm:px-6 sm:pt-10">
      {step !== 'done' && <div className="mb-7 text-center"><div className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-primary shadow-sm"><Sparkles className="h-4 w-4"/>Family enrollment</div><h1 className="mt-3 text-3xl font-extrabold sm:text-4xl">Let’s get learning!</h1><p className="mt-2 text-muted-foreground">Register your learner(s) for TrueLearners language courses.</p></div>}
      {step !== 'done' && <Progress step={step}/>}
      {error && <div className="my-5 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm" role="alert">{error}</div>}
      {showErrors && step === 'learners' && hasDuplicateLearnerEmails && <div className="my-4 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm" role="alert">Each learner needs a unique email address to use as their Moodle username.</div>}
      {loadingCourses && step === 'learners' ? <div className="rounded-2xl bg-card p-8 text-center text-muted-foreground"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading current courses…</div> : null}
      {!loadingCourses && step === 'family' && <FamilyStep draft={draft} setDraft={setDraft} showErrors={showErrors} onNext={continueFamily} onSignIn={() => loginWithRedirect()}/>}
      {!loadingCourses && step === 'learners' && <section className="space-y-5"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-2xl font-bold">Tell us about your learners</h2><p className="mt-1 text-muted-foreground">Each child has their own grade and course selection.</p></div><Button type="button" variant="outline" className="shrink-0" aria-label="Add another learner" onClick={() => setDraft(d => ({ ...d, learners: [...d.learners, { firstName: '', lastName: '', email: '', grade: '', courseId: '' }] }))}><Plus className="mr-1 h-4 w-4"/><span className="hidden sm:inline">Add learner</span></Button></div>
        {draft.learners.map((learner, index) => <LearnerCard key={index} index={index} value={learner} courses={courses} showErrors={showErrors} canRemove={draft.learners.length > 1} onChange={value => setLearner(index, value)} onRemove={() => setDraft(d => ({ ...d, learners: d.learners.filter((_, i) => i !== index) }))}/>)}
        <div className="flex flex-col-reverse justify-between gap-3 pt-2 sm:flex-row"><Button type="button" variant="ghost" onClick={() => setStep('family')}><ArrowLeft className="mr-2 h-4 w-4"/>Back</Button><Button type="button" className="btn-playful" onClick={continueLearners}>Review registration<ArrowRight className="ml-2 h-4 w-4"/></Button></div>
      </section>}
      {!loadingCourses && step === 'review' && <ReviewStep draft={draft} courses={courses} busy={busy} onEdit={() => setStep('learners')} onBack={() => setStep('family')} onSubmit={submit}/>}
      {step === 'done' && result && <Confirmation result={result} email={draft.familyEmail} saved={saved} authLoading={authLoading} onSave={() => { if (!user) { sessionStorage.setItem('truelearners-pending-save', result.enrollmentId); loginWithRedirect(); } }} onRestart={startAgain}/>}
    </main><footer className="pb-8 text-center text-sm text-muted-foreground">Questions? <a className="font-semibold text-primary underline-offset-4 hover:underline" href="mailto:support@truelearners.org">support@truelearners.org</a></footer>
  </div>;
}

function Progress({ step }: { step: Step }) {
  const active = step === 'family' ? 1 : step === 'learners' ? 2 : 3;
  const labels = ['Family', 'Learners', 'Review'];
  return <div className="mb-7 rounded-2xl bg-card px-5 py-4 shadow-sm">
    <div className="mb-3 flex justify-between text-xs font-semibold text-muted-foreground sm:text-sm">
      {labels.map((label, i) => <span key={label} aria-current={i + 1 === active ? 'step' : undefined} className={i + 1 <= active ? 'text-primary' : ''}>{i + 1}. {label}</span>)}
    </div>
    <div role="progressbar" aria-label={`Step ${active} of 3: ${labels[active - 1]}`} aria-valuemin={1} aria-valuemax={3} aria-valuenow={active} className="h-2 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${active / 3 * 100}%` }}/>
    </div>
  </div>;
}
function FamilyStep({ draft, setDraft, showErrors, onNext, onSignIn }: { draft: Draft; setDraft: (value: (d: Draft) => Draft) => void; showErrors: boolean; onNext: () => void; onSignIn: () => void }) { return <section className="form-panel"><div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-2xl font-bold">Parent or guardian</h2><p className="mt-1 text-muted-foreground">Who should we send the confirmation to?</p></div><GraduationCap className="h-8 w-8 text-primary"/></div><div className="mb-5 rounded-xl bg-accent/60 p-4 text-sm"><strong>Been here before?</strong> <button type="button" className="ml-1 font-bold text-primary underline underline-offset-4" onClick={onSignIn}>Sign in to save and load your family details</button></div><div className="space-y-4"><div><Label htmlFor="guardian">Parent or guardian name <span aria-hidden="true">*</span></Label><Input id="guardian" required autoComplete="name" value={draft.guardianName} onChange={e => setDraft(d => ({ ...d, guardianName: e.target.value }))} aria-invalid={showErrors && draft.guardianName.trim().length < 2 || undefined} aria-describedby={showErrors && draft.guardianName.trim().length < 2 ? 'guardian-error' : undefined}/>{showErrors && draft.guardianName.trim().length < 2 && <p id="guardian-error" className="field-error">Enter the parent or guardian’s name.</p>}</div><div><Label htmlFor="email">Family email <span aria-hidden="true">*</span></Label><Input id="email" required type="email" inputMode="email" autoComplete="email" value={draft.familyEmail} onChange={e => setDraft(d => ({ ...d, familyEmail: e.target.value }))} aria-describedby={`email-hint${showErrors && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.familyEmail) ? ' email-error' : ''}`} aria-invalid={showErrors && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.familyEmail) || undefined}/><p id="email-hint" className="mt-1 text-xs text-muted-foreground">We’ll send your confirmation and enrollment codes here.</p>{showErrors && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.familyEmail) && <p id="email-error" className="field-error">Enter a valid email address.</p>}</div><div><Label htmlFor="phone">Phone <span className="text-muted-foreground">(optional)</span></Label><Input id="phone" type="tel" autoComplete="tel" value={draft.phone} onChange={e => setDraft(d => ({ ...d, phone: e.target.value }))}/></div></div><div className="mt-6 flex justify-end"><Button type="button" className="btn-playful" onClick={onNext}>Continue to learners<ArrowRight className="ml-2 h-4 w-4"/></Button></div></section>; }
function ReviewStep({ draft, courses, busy, onEdit, onBack, onSubmit }: { draft: Draft; courses: Course[]; busy: boolean; onEdit: () => void; onBack: () => void; onSubmit: () => void }) { return <section className="form-panel"><div className="mb-5"><h2 className="text-2xl font-bold">Review your registration</h2><p className="mt-1 text-muted-foreground">Check the details before completing your registration.</p></div><div className="summary-card"><div><p className="font-semibold">{draft.guardianName}</p><p className="text-sm text-muted-foreground">{draft.familyEmail}{draft.phone && ` · ${draft.phone}`}</p></div><Button type="button" variant="ghost" onClick={onBack}>Edit</Button></div><div className="space-y-3">{draft.learners.map((learner, i) => { const course = courses.find(c => c.id === learner.courseId); return <div key={i} className="summary-card"><div><p className="font-semibold">{learner.firstName} {learner.lastName} · {learner.grade}</p><p className="text-sm text-muted-foreground">{course?.courseName ?? 'No course selected'}</p></div><Button type="button" variant="ghost" onClick={onEdit}>Edit</Button></div>; })}</div><div className="mt-6 flex flex-col-reverse justify-between gap-3 sm:flex-row"><Button type="button" variant="ghost" onClick={onEdit}><ArrowLeft className="mr-2 h-4 w-4"/>Back to learners</Button><Button type="button" className="btn-playful" disabled={busy} onClick={onSubmit}>{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Submitting…</> : <>Complete registration<ArrowRight className="ml-2 h-4 w-4"/></>}</Button></div></section>; }
function Confirmation({ result, email, saved, authLoading, onSave, onRestart }: { result: SubmitEnrollmentOutputType; email: string; saved: boolean; authLoading: boolean; onSave: () => void; onRestart: () => void }) { return <section className="form-panel text-center"><div className="success-icon mx-auto"><CheckCircle2 className="h-9 w-9"/></div><h1 className="mt-4 text-3xl font-extrabold">You’re registered!</h1><p className="mt-2 text-muted-foreground">{result.emailSent ? `Your registration details and any available Moodle access information have been sent to ${email}.` : `Your registration is saved, but we couldn’t send the email just now. Please contact support so we can help with Moodle access.`}</p><a href="https://truelearners.org" className="btn-playful mt-5 inline-flex items-center justify-center rounded-xl px-5 py-3 font-bold text-primary-foreground">Go to the main website<ArrowRight className="ml-2 h-4 w-4"/></a><div className="mt-7 space-y-3 text-left">{result.learners.map(learner => <div key={learner.id} className="rounded-xl border bg-card p-4"><p className="font-bold">{learner.name} · {learner.grade}</p><p className="mb-1 text-sm text-muted-foreground">{learner.courseName}</p><p className="mb-3 text-sm font-semibold">{learner.moodleEnrolled ? 'Moodle account ready · enrolled in this course' : 'Moodle enrollment unavailable · use the fallback key below'}</p>{!learner.moodleEnrolled && <><div className="flex items-center gap-3"><code className="rounded-lg bg-muted px-4 py-2 text-lg font-bold tracking-wider">{learner.enrollmentCode}</code><Button type="button" variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(learner.enrollmentCode); toast.success('Code copied.'); } catch { toast.error('Could not copy. Please select the code and copy it.'); } }}><Copy className="mr-2 h-4 w-4"/>Copy</Button></div><p className="mt-3 text-sm">Use this key to enroll in {learner.courseName} as the fallback.</p></>}</div>)}</div><div className="next-steps mt-5 text-left"><h2 className="font-bold">How to log in</h2><ol className="mt-2 list-decimal space-y-1 pl-5 text-sm"><li>Open <a className="font-semibold underline" href="https://truelearners.org">truelearners.org</a> and click <strong>Log in</strong>.</li><li>Enter the Moodle username and temporary password from your email. New accounts must set a new password immediately after the first login.</li><li>Once logged in, learners can open their assigned course and access its assignments.</li><li>If Moodle enrollment could not be completed, use the fallback course key shown above. Questions? <a className="font-semibold underline" href="mailto:support@truelearners.org">Contact support</a>.</li></ol></div><div className="mt-5 rounded-xl border-2 border-dashed border-primary/50 bg-accent/40 p-4 text-left"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="font-bold">Save your family for next year</p><p className="text-sm text-muted-foreground">Sign in with this email to re-enroll faster next year.</p></div>{saved ? <span className="text-sm font-bold text-primary">Saved for next year ✓</span> : <Button type="button" onClick={onSave} disabled={authLoading} className="btn-playful">{authLoading ? 'Loading…' : <><Mail className="mr-2 h-4 w-4"/>Save my details</>}</Button>}</div></div><Button type="button" variant="ghost" className="mt-5" onClick={onRestart}>Register another family</Button></section>; }
