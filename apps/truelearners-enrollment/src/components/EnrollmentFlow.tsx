import { useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod/v3';
import { ArrowLeft, ArrowRight, CheckCircle2, GraduationCap, Heart, LoaderCircle, Plus, Sparkles, X } from 'lucide-react';
import { useAuth, logout } from 'zitejs/auth';
import { getCourses, type GetCoursesOutputType } from '../functions/getCourses.functions';
import { getSavedFamily } from '../functions/getSavedFamily.functions';
import { submitEnrollment } from '../functions/submitEnrollment.functions';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Checkbox } from '@project/components/ui/checkbox';
import { Toaster } from '@project/components/ui/sonner';
import { toast } from 'sonner';
import { AgreementStep } from './AgreementStep';
import { AgreementReader } from './AgreementReader';
import { CourseSelectionCard, LearnerDetailsCard, type LearnerDraft } from './LearnerCard';
import type { GetAgreementSessionOutputType } from '../functions/getAgreementSession.functions';
import type { Course } from '../lib/courses';

const LOGO = 'https://images.fillout.com/orgid-920512/flowpublicid-account/widgetid-branding-kit-logo/wE6QJUzte8wxyAstA3cpBY/logo-primary.png';
type Step = 'family' | 'student' | 'agreement' | 'addMore' | 'courses' | 'rules' | 'review';
type Draft = { guardianName: string; guardianRelationship: string; familyEmail: string; phone: string; learners: LearnerDraft[]; activeIndex: number; step: Step; rulesAccepted: boolean; rulesReachedEnd: boolean };
type Props = { onCompleted: () => void; onCancel?: () => void; sessionToken?: string; familyEmail?: string };
const freshId = () => globalThis.crypto?.randomUUID?.() ?? `tl-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const newLearner = (): LearnerDraft => ({ id: freshId(), firstName: '', lastName: '', email: '', grade: '', courseId: '', studentSignature: '', guardianSignature: '', agreementAccepted: false, agreementReachedEnd: false, signingSessionToken: '' });
const familySchema = z.object({ guardianName: z.string().trim().min(2, 'Enter the parent or guardian’s full name.'), guardianRelationship: z.string().trim().min(2, 'Enter your relationship to the student(s).'), phone: z.string().trim().max(40) });
const studentSchema = z.object({ firstName: z.string().trim().min(1, 'Enter the student’s first name.'), lastName: z.string().trim().min(1, 'Enter the student’s last name.'), email: z.string().trim().email('Enter a valid student email.'), grade: z.string().min(1, 'Choose the student’s current grade.') });
function storageKey(userId: string) { return `truelearners-family-registration:${userId}`; }
function readDraft(key: string, email: string): Draft {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return { guardianName: '', guardianRelationship: '', familyEmail: email, phone: '', learners: [newLearner()], activeIndex: 0, step: 'family', rulesAccepted: false, rulesReachedEnd: false, ...JSON.parse(saved) };
  } catch { /* Use a clean draft when browser storage is unavailable or invalid. */ }
  return { guardianName: '', guardianRelationship: '', familyEmail: email, phone: '', learners: [newLearner()], activeIndex: 0, step: 'family', rulesAccepted: false, rulesReachedEnd: false };
}

export function EnrollmentFlow({ onCompleted, onCancel, sessionToken, familyEmail = '' }: Props) {
  const { user } = useAuth();
  const idempotencyKey = useRef(freshId());
  const key = user ? storageKey(user.id) : sessionToken ? storageKey(familyEmail) : '';
  const [draft, setDraft] = useState(() => readDraft(key, user?.email ?? familyEmail));
  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [loadingFamily, setLoadingFamily] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const profileLoaded = useRef(false);
  const learner = draft.learners[draft.activeIndex] ?? draft.learners[0];
  const familyValidation = familySchema.safeParse({ guardianName: draft.guardianName, guardianRelationship: draft.guardianRelationship, phone: draft.phone });
  const studentValidation = learner ? studentSchema.safeParse(learner) : { success: false as const };
  const coursesValid = useMemo(() => draft.learners.length > 0 && draft.learners.every(item => courses.some(course => course.id === item.courseId && course.availability === 'Open' && gradeNumber(item.grade) >= course.minimumGrade)), [draft.learners, courses]);

  useEffect(() => { getCourses({ data: {} }).then((result: GetCoursesOutputType) => setCourses(result.courses as Course[])).catch(() => setError('We couldn’t load course options. Please refresh and try again.')).finally(() => setLoadingCourses(false)); }, []);
  useEffect(() => { if (key) localStorage.setItem(key, JSON.stringify(draft)); }, [key, draft]);
  useEffect(() => {
    if ((!user && !sessionToken) || profileLoaded.current) {
      if (!user && !sessionToken) setLoadingFamily(false);
      return;
    }
    profileLoaded.current = true;
    getSavedFamily({ data: { sessionToken: sessionToken || undefined } }).then(({ family }) => {
      if (!family) return;
      setDraft(current => {
        if (current.guardianName || current.learners.some(row => row.firstName || row.lastName)) return current;
        const existing = family.learners.map(row => ({ ...newLearner(), id: row.id, recordId: row.id, firstName: row.firstName, lastName: row.lastName, email: row.email, grade: row.grade, agreementOnFile: row.agreementOnFile }));
        return { ...current, guardianName: family.guardianName, familyEmail: user?.email ?? familyEmail, phone: family.phone, learners: existing.length ? existing : current.learners };
      });
      toast.success('Welcome back — we loaded your family details and updated student grades for this year.');
    }).catch(() => {}).finally(() => setLoadingFamily(false));
  }, [user, sessionToken, familyEmail]);

  const setStep = (step: Step) => setDraft(current => ({ ...current, step }));
  const updateLearner = (index: number, next: LearnerDraft) => setDraft(current => {
    const old = current.learners[index];
    const identityChanged = old && ['firstName', 'lastName', 'email', 'grade'].some(field => old[field as keyof LearnerDraft] !== next[field as keyof LearnerDraft]);
    const safe = identityChanged && !old?.agreementOnFile ? { ...next, guardianSignature: '', studentSignature: '', agreementAccepted: false, agreementReachedEnd: false, signingSessionToken: '' } : next;
    return { ...current, learners: current.learners.map((item, i) => i === index ? safe : item) };
  });
  const nextFamily = () => {
    setShowErrors(true);
    if (!familyValidation.success) return;
    setShowErrors(false); setStep('student');
  };
  const nextStudent = () => {
    setShowErrors(true);
    if (!studentValidation.success) return;
    setShowErrors(false); setStep(learner.agreementOnFile ? 'addMore' : 'agreement');
  };
  const signaturesReceived = (result: GetAgreementSessionOutputType, token: string) => {
    setDraft(current => ({ ...current, learners: current.learners.map((item, index) => index === current.activeIndex ? { ...item, guardianSignature: result.guardianSignature ?? '', studentSignature: result.studentSignatures?.[0]?.signature ?? '', signingSessionToken: token, agreementAccepted: true, agreementReachedEnd: true } : item) }));
  };
  const addStudent = () => {
    setDraft(current => ({ ...current, learners: [...current.learners, newLearner()], activeIndex: current.learners.length, step: 'student' }));
    setShowErrors(false);
  };
  const submit = async () => {
    setShowErrors(true); setError('');
    if (!coursesValid || !draft.rulesAccepted) return;
    setBusy(true);
    try {
      await submitEnrollment({ data: {
        sessionToken: sessionToken || undefined,
        submissionId: idempotencyKey.current,
        guardianName: draft.guardianName.trim(), guardianRelationship: draft.guardianRelationship.trim(),
        familyEmail: user?.email ?? draft.familyEmail, phone: draft.phone.trim() || undefined,
        agreementAccepted: true,
        learners: draft.learners.map(item => ({
          id: item.id, recordId: item.recordId, firstName: item.firstName.trim(), lastName: item.lastName.trim(),
          email: item.email.trim().toLowerCase(), grade: item.grade, courseId: item.courseId,
          studentSignature: item.studentSignature || undefined, guardianSignature: item.guardianSignature || undefined,
          signingSessionToken: item.signingSessionToken || undefined,
        })),
      } });
      if (key) localStorage.removeItem(key);
      toast.success('Registration complete — opening your family dashboard.');
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We couldn’t complete registration. Your answers are saved so you can retry.');
    } finally { setBusy(false); }
  };

  const progress = draft.step === 'family' ? 1 : ['student', 'agreement', 'addMore'].includes(draft.step) ? 2 : draft.step === 'courses' ? 3 : draft.step === 'rules' ? 4 : 5;
  const selectedLearners = draft.learners.map(item => ({ ...item }));
  if (!user && !sessionToken) return <div className="grid min-h-screen place-items-center p-6 text-center">Please sign in to start a family registration.</div>;
  if (loadingCourses || loadingFamily) return <EnrollmentLoading/>;

  return <div className="min-h-screen bg-background text-foreground"><Toaster/><header className="brand-header"><div className="container mx-auto flex items-center justify-between gap-4 px-4 py-3 sm:px-6"><img src={LOGO} alt="TrueLearners" className="brand-logo"/><div className="flex items-center gap-3"><span className="hidden items-center gap-2 text-sm font-medium text-foreground sm:flex"><Heart className="h-4 w-4 text-primary"/>A joyful start to learning</span>{onCancel && <Button variant="ghost" size="sm" onClick={onCancel}><X className="mr-1 h-4 w-4"/>Dashboard</Button>}<Button variant="ghost" size="sm" onClick={() => void logout()}>Sign out</Button></div></div></header>
    <main className="container mx-auto max-w-3xl px-4 pb-12 pt-7 sm:px-6 sm:pt-10">
      <div className="mb-7 text-center"><div className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-primary shadow-sm"><Sparkles className="h-4 w-4"/>Family enrollment</div><h1 className="mt-3 text-3xl font-extrabold sm:text-4xl">Let’s get learning!</h1><p className="mt-2 text-muted-foreground">Register your learner(s) for TrueLearners language courses.</p></div>
      <Progress step={progress}/>
      {error && <div className="my-5 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm" role="alert">{error}</div>}
      {loadingCourses && ['courses', 'rules', 'review'].includes(draft.step) ? <div className="rounded-2xl bg-card p-8 text-center text-muted-foreground"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>Loading current courses…</div> : <>
        {draft.step === 'family' && <FamilyStep draft={draft} setDraft={setDraft} showErrors={showErrors} validation={familyValidation} onNext={nextFamily}/>}
        {draft.step === 'student' && learner && <section className="space-y-5"><div className="form-panel"><h2 className="text-2xl font-bold">Student {draft.activeIndex + 1} of {draft.learners.length}</h2><p className="mt-1 text-sm text-muted-foreground">Add each student’s details, then complete their agreement once.</p>{learner.agreementOnFile && <p className="mt-3 rounded-lg bg-accent/40 p-3 text-sm font-semibold text-secondary">A signed agreement is already saved for this student. No need to sign it again.</p>}</div><LearnerDetailsCard index={draft.activeIndex} value={learner} showErrors={showErrors} canRemove={draft.learners.length > 1} onChange={value => updateLearner(draft.activeIndex, value)} onRemove={() => setDraft(current => { const learners = current.learners.filter((_, i) => i !== current.activeIndex); return { ...current, learners, activeIndex: Math.max(0, current.activeIndex - 1) }; })}/><div className="flex justify-between gap-3"><Button type="button" variant="ghost" onClick={() => setStep('family')}><ArrowLeft className="mr-2 h-4 w-4"/>Family details</Button><Button type="button" className="btn-playful" onClick={nextStudent}>Continue to agreement<ArrowRight className="ml-2 h-4 w-4"/></Button></div></section>}
        {draft.step === 'agreement' && learner && <AgreementStep guardianName={draft.guardianName} guardianRelationship={draft.guardianRelationship} learners={[learner]} accepted={Boolean(learner.agreementAccepted)} setAccepted={value => updateLearner(draft.activeIndex, { ...learner, agreementAccepted: value })} reachedEnd={Boolean(learner.agreementReachedEnd)} setReachedEnd={value => updateLearner(draft.activeIndex, { ...learner, agreementReachedEnd: value })} guardianSignature={learner.guardianSignature ?? ''} setGuardianSignature={value => updateLearner(draft.activeIndex, { ...learner, guardianSignature: value })} setLearnerSignature={(id, value) => updateLearner(draft.activeIndex, { ...learner, studentSignature: value })} existingToken={learner.signingSessionToken ?? ''} onTokenCreated={value => updateLearner(draft.activeIndex, { ...learner, signingSessionToken: value })} onSignaturesReceived={signaturesReceived} onBack={() => setStep('student')} onContinue={() => setStep('addMore')}/>}
        {draft.step === 'addMore' && <section className="form-panel space-y-5"><div className="flex items-center gap-2 rounded-xl bg-accent/50 p-4"><CheckCircle2 className="h-5 w-5 text-secondary"/><p className="font-semibold">{learner?.firstName} {learner?.lastName} is ready</p></div><div><h2 className="text-2xl font-bold">Add another student?</h2><p className="mt-1 text-muted-foreground">You can add another child now, or move on to choosing courses.</p></div><div className="flex flex-col gap-3 sm:flex-row"><Button type="button" variant="outline" onClick={addStudent}><Plus className="mr-2 h-4 w-4"/>Add another student</Button><Button type="button" className="btn-playful" onClick={() => setStep('courses')}>Skip — choose courses<ArrowRight className="ml-2 h-4 w-4"/></Button></div><div className="rounded-xl border bg-background p-4"><p className="mb-2 font-semibold">Your students</p>{selectedLearners.map((item, index) => <div key={item.id} className="flex justify-between border-t py-2 text-sm"><span>{item.firstName} {item.lastName} · {item.grade}</span><span className="text-muted-foreground">{item.agreementOnFile ? 'Already signed' : item.studentSignature ? 'Signed' : 'Agreement pending'}</span></div>)}</div></section>}
        {draft.step === 'courses' && <section className="space-y-5"><div className="form-panel"><h2 className="text-2xl font-bold">Courses available for your students</h2><p className="mt-1 text-sm text-muted-foreground">Choose one eligible course for each student. Existing Moodle accounts will be reused.</p></div>{draft.learners.map((item, index) => <CourseSelectionCard key={item.id} index={index} value={item} courses={courses} showErrors={showErrors} onChange={value => updateLearner(index, value)}/ >)}{showErrors && !coursesValid && <p className="field-error">Choose an available course for every student.</p>}<div className="flex justify-between"><Button type="button" variant="ghost" onClick={() => setStep('addMore')}><ArrowLeft className="mr-2 h-4 w-4"/>Back</Button><Button type="button" className="btn-playful" onClick={() => { setShowErrors(true); if (coursesValid) { setShowErrors(false); setStep('rules'); } }}>Continue to rules<ArrowRight className="ml-2 h-4 w-4"/></Button></div></section>}
        {draft.step === 'rules' && <section className="space-y-5"><div className="form-panel"><h2 className="text-2xl font-bold">Rules &amp; regulations</h2><p className="mt-1 text-sm text-muted-foreground">Please review the TrueLearners guidelines before completing course enrollment.</p><div className="mt-4"><AgreementReader onReadToEnd={() => setDraft(current => ({ ...current, rulesReachedEnd: true }))}/></div><label className="mt-4 flex items-start gap-3 rounded-xl bg-accent/35 p-4 text-sm"><Checkbox checked={draft.rulesAccepted} disabled={!draft.rulesReachedEnd} onCheckedChange={value => setDraft(current => ({ ...current, rulesAccepted: value === true }))}/><span>I have read and accept the rules and regulations for the selected courses.</span></label>{!draft.rulesReachedEnd && <p className="mt-2 text-xs text-muted-foreground">Scroll to the bottom of the guidelines to enable your confirmation.</p>}</div><div className="flex justify-between"><Button type="button" variant="ghost" onClick={() => setStep('courses')}><ArrowLeft className="mr-2 h-4 w-4"/>Back to courses</Button><Button type="button" className="btn-playful" disabled={!draft.rulesAccepted} onClick={() => setStep('review')}>Review enrollment<ArrowRight className="ml-2 h-4 w-4"/></Button></div></section>}
        {draft.step === 'review' && <ReviewStep draft={draft} courses={courses} busy={busy} onEdit={setStep} onSubmit={submit}/>}
      </>}
    </main><footer className="pb-8 text-center text-sm text-muted-foreground">Questions? <a className="font-semibold text-primary underline-offset-4 hover:underline" href="mailto:support@truelearners.org">support@truelearners.org</a></footer>
  </div>;
}

function FamilyStep({ draft, setDraft, showErrors, validation, onNext }: { draft: Draft; setDraft: (fn: (old: Draft) => Draft) => void; showErrors: boolean; validation: ReturnType<typeof familySchema.safeParse>; onNext: () => void }) {
  const errors = validation.success ? {} : Object.fromEntries(validation.error.issues.map(issue => [issue.path[0], issue.message]));
  return <section className="form-panel"><div className="mb-5 flex items-center justify-between gap-3"><div><h2 className="text-2xl font-bold">Parent or guardian</h2><p className="mt-1 text-muted-foreground">Who is registering and signing for the family?</p></div><GraduationCap className="h-8 w-8 text-primary"/></div><div className="space-y-4"><Field id="guardian" label="Parent or guardian legal name" value={draft.guardianName} error={showErrors ? String(errors.guardianName ?? '') : ''} onChange={value => setDraft(current => ({ ...current, guardianName: value }))}/><Field id="relationship" label="Relationship to student(s)" value={draft.guardianRelationship} error={showErrors ? String(errors.guardianRelationship ?? '') : ''} onChange={value => setDraft(current => ({ ...current, guardianRelationship: value }))}/><div><Label htmlFor="family-email">Family email</Label><Input id="family-email" type="email" value={draft.familyEmail} readOnly disabled/><p className="mt-1 text-xs text-muted-foreground">This verified email is your family portal sign-in.</p></div><div><Label htmlFor="family-phone">Phone</Label><Input id="family-phone" type="tel" autoComplete="tel" value={draft.phone} onChange={event => setDraft(current => ({ ...current, phone: event.target.value }))}/></div></div><div className="mt-6 flex justify-end"><Button type="button" className="btn-playful" onClick={onNext}>Continue<ArrowRight className="ml-2 h-4 w-4"/></Button></div></section>;
}
function Field({ id, label, value, error, onChange }: { id: string; label: string; value: string; error: string; onChange: (value: string) => void }) { return <div><Label htmlFor={id}>{label} <span aria-hidden="true">*</span></Label><Input id={id} value={value} onChange={event => onChange(event.target.value)} aria-invalid={Boolean(error) || undefined}/>{error && <p className="field-error">{error}</p>}</div>; }
function Progress({ step }: { step: number }) { const labels = ['Family', 'Student & agreement', 'Add students', 'Courses', 'Rules', 'Review']; return <div className="mb-7 rounded-2xl bg-card px-5 py-4 shadow-sm"><div className="mb-3 flex justify-between gap-2 text-[10px] font-semibold text-muted-foreground sm:text-sm">{labels.map((label, index) => <span key={label} aria-current={index + 1 === step ? 'step' : undefined} className={index + 1 <= step ? 'text-primary' : ''}>{index + 1}. {label}</span>)}</div><div role="progressbar" aria-label={`Step ${step} of 6`} aria-valuemin={1} aria-valuemax={6} aria-valuenow={step} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${step / 6 * 100}%` }}/></div></div>; }
function ReviewStep({ draft, courses, busy, onEdit, onSubmit }: { draft: Draft; courses: Course[]; busy: boolean; onEdit: (step: Step) => void; onSubmit: () => void }) { return <section className="form-panel"><div className="mb-5"><h2 className="text-2xl font-bold">Review your registration</h2><p className="mt-1 text-sm text-muted-foreground">Each signed agreement is stored once on that student’s record.</p></div><div className="summary-card"><div><p className="font-semibold">{draft.guardianName}</p><p className="text-sm text-muted-foreground">{draft.guardianRelationship} · {draft.familyEmail}{draft.phone && ` · ${draft.phone}`}</p></div><Button type="button" variant="ghost" onClick={() => onEdit('family')}>Edit</Button></div><div className="space-y-3">{draft.learners.map(item => { const course = courses.find(row => row.id === item.courseId); return <div key={item.id} className="summary-card"><div><p className="font-semibold">{item.firstName} {item.lastName} · {item.grade}</p><p className="text-sm text-muted-foreground">{course?.courseName ?? 'Course not selected'}</p><p className="mt-1 text-xs font-semibold text-secondary">{item.agreementOnFile ? 'Existing signed agreement on file' : 'Student and guardian agreement signed'}</p></div><Button type="button" variant="ghost" onClick={() => onEdit('courses')}>Edit</Button></div>; })}</div><p className="mt-4 text-sm text-muted-foreground">By completing registration, you confirm the rules and regulations have been accepted.</p><div className="mt-6 flex flex-col-reverse justify-between gap-3 sm:flex-row"><Button type="button" variant="ghost" onClick={() => onEdit('rules')}><ArrowLeft className="mr-2 h-4 w-4"/>Back to rules</Button><Button type="button" className="btn-playful" disabled={busy} onClick={onSubmit}>{busy ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin"/>Enrolling…</> : <>Complete registration<ArrowRight className="ml-2 h-4 w-4"/></>}</Button></div></section>; }
function EnrollmentLoading() { return <div className="grid min-h-screen place-items-center bg-background p-6 text-center"><div role="status" className="flex flex-col items-center gap-5"><div className="loader" aria-hidden="true"/><p className="font-semibold text-foreground">Preparing your family enrollment…</p><span className="sr-only">Loading courses and saved family details.</span></div></div>; }
function gradeNumber(value: string) { return value === 'Kindergarten' ? 0 : Number(value.replace('Grade ', '')); }
