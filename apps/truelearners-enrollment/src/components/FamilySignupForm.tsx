import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, LoaderCircle, Mail, UserRound } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { completeFamilyPortalSignup, startFamilyPortalSignup } from '../functions/clerkPortal.functions';

type Stage = 'details' | 'verify' | 'complete';
export default function FamilySignupForm({ error, busy, onBack, onGoogle, onClear }: { error: string; busy: boolean; onBack: () => void; onGoogle: () => void; onClear: () => void }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<Stage>('details');
  const [submitting, setSubmitting] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  async function sendCode() {
    setFormError(''); onClear(); setSubmitting(true);
    try { await startFamilyPortalSignup({ data: { firstName, lastName, email, username } }); setStage('verify'); setResendIn(60); }
    catch (err) { setFormError(err instanceof Error ? err.message : 'We could not send a verification code. Please try again.'); }
    finally { setSubmitting(false); }
  }

  async function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) { setFormError('Your password must be at least 8 characters.'); return; }
    await sendCode();
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setFormError(''); onClear(); setSubmitting(true);
    try { await completeFamilyPortalSignup({ data: { firstName, lastName, email, username, password, code } }); setStage('complete'); setPassword(''); setCode(''); }
    catch (err) { setFormError(err instanceof Error ? err.message : 'We could not verify your code. Please try again.'); }
    finally { setSubmitting(false); }
  }

  if (stage === 'complete') return <div className="pt-5 text-center"><CheckCircle2 className="mx-auto h-11 w-11 text-primary"/><h2 className="mt-4 text-2xl font-extrabold">Your account is ready</h2><p className="mt-2 text-sm text-muted-foreground">Your email is verified and your TrueLearners account was created. Log in with your username and password to open the Family Portal.</p><Button className="mt-6 w-full" onClick={onBack}>Log in to the Family Portal</Button></div>;

  return <div className="pt-4"><Button variant="ghost" size="sm" onClick={onBack}>← Back to log in</Button><h2 className="mt-3 text-center text-2xl font-extrabold">{stage === 'verify' ? 'Check your email' : 'Create your TrueLearners account'}</h2><p className="mt-2 text-center text-sm text-muted-foreground">{stage === 'verify' ? `Enter the 6-digit code we sent to ${email}.` : 'Create an account with your name, email, username, and password.'}</p>
    {stage === 'details' ? <form className="mt-6 space-y-4" onSubmit={submitDetails}>
      <div className="grid grid-cols-2 gap-3"><div className="space-y-2"><Label htmlFor="family-signup-first-name">First name</Label><Input id="family-signup-first-name" autoComplete="given-name" required maxLength={100} value={firstName} onChange={event => setFirstName(event.target.value)} placeholder="First name"/></div><div className="space-y-2"><Label htmlFor="family-signup-last-name">Last name</Label><Input id="family-signup-last-name" autoComplete="family-name" required maxLength={100} value={lastName} onChange={event => setLastName(event.target.value)} placeholder="Last name"/></div></div>
      <div className="space-y-2"><Label htmlFor="family-signup-email">Email</Label><Input id="family-signup-email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com"/></div>
      <div className="space-y-2"><Label htmlFor="family-signup-username">Username</Label><Input id="family-signup-username" autoComplete="username" required minLength={4} maxLength={64} pattern="[A-Za-z0-9_-]+" value={username} onChange={event => setUsername(event.target.value)} placeholder="Choose a username"/><p className="text-xs text-muted-foreground">Use 4–64 letters, numbers, underscores, or hyphens.</p></div>
      <div className="space-y-2"><Label htmlFor="family-signup-password">Password</Label><Input id="family-signup-password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters"/></div>
      {(formError || error) && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{formError || error}</p>}
      <Button type="submit" className="w-full" disabled={submitting || busy}>{submitting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <UserRound className="mr-2 h-4 w-4"/>}{submitting ? 'Sending verification code…' : 'Sign up'}</Button>
      <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border"/>or sign in separately<span className="h-px flex-1 bg-border"/></div>
      <Button type="button" variant="outline" className="w-full" disabled={busy || submitting} onClick={onGoogle}>{busy ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Mail className="mr-2 h-4 w-4"/>}Continue with Google</Button>
    </form> : <form className="mt-6 space-y-4" onSubmit={verifyCode}>
      <div className="space-y-2"><Label htmlFor="family-signup-code">Verification code</Label><Input id="family-signup-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code"/></div>
      {(formError || error) && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{formError || error}</p>}
      <Button type="submit" className="w-full" disabled={submitting || busy || code.length !== 6}>{submitting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <CheckCircle2 className="mr-2 h-4 w-4"/>}{submitting ? 'Verifying and creating account…' : 'Verify and create account'}</Button>
      <Button type="button" variant="ghost" className="w-full" disabled={submitting || busy || resendIn > 0} onClick={() => void sendCode()}>{resendIn ? `Resend code in ${resendIn}s` : 'Resend code'}</Button>
      <p className="text-center text-xs text-muted-foreground">The code expires in 10 minutes. Your password is only sent to Clerk after your email code is verified.</p>
    </form>}
  </div>;
}
