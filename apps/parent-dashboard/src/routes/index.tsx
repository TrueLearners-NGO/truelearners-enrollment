import { createFileRoute, Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { ArrowUpRight, BriefcaseBusiness, ChevronDown, ExternalLink, Search } from 'lucide-react';
import { BrandLockup } from '../components/BrandLockup';
import { listPublishedJobs } from '../functions/jobs.functions';
import { ApplicantSignIn } from '../components/ApplicantSignIn';
import { useApplicantAuth } from '../hooks/useApplicantAuth';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'Opportunities | TrueLearners' }, { name: 'description', content: 'Explore volunteer and career opportunities with TrueLearners.' }] }),
  loader: () => listPublishedJobs(),
  component: JobBoard,
});

function JobBoard() {
  const jobs = Route.useLoaderData();
  const auth = useApplicantAuth();
  const [search, setSearch] = useState('');
  const [team, setTeam] = useState('All teams');
  const [type, setType] = useState('All types');
  const teams = useMemo(() => [...new Set(jobs.map(job => job.team))].sort(), [jobs]);
  const visible = jobs.filter(job => `${job.title} ${job.summary} ${job.team}`.toLowerCase().includes(search.toLowerCase()) && (team === 'All teams' || job.team === team) && (type === 'All types' || job.jobType === type));
  const groups = [...new Set(visible.map(job => job.team))].map(name => [name, visible.filter(job => job.team === name)] as const);
  return <main className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border/70 bg-card/80"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
      <Link to="/" aria-label="TrueLearners Opportunities home" className="flex items-center"><BrandLockup/></Link>
      <nav className="flex flex-wrap items-center gap-2 sm:gap-4">{auth.identity ? <>{auth.identity.profileImageUrl && <img src={auth.identity.profileImageUrl} alt="" className="h-8 w-8 rounded-full object-cover"/>}<span className="hidden text-sm text-muted-foreground sm:inline">{auth.identity.name}</span><Link to="/my-applications" className="rounded-full px-3 py-2 text-sm font-medium hover:bg-muted">My applications</Link>{auth.identity.provider === 'clerk' && <a href="https://accounts.truelearners.org/user" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium text-primary hover:bg-muted"><ExternalLink className="h-3.5 w-3.5"/>Manage account</a>}<button onClick={auth.clear} className="rounded-full border border-border px-4 py-2 text-sm font-semibold">Sign out</button></> : <><Link to="/my-applications" className="rounded-full px-3 py-2 text-sm font-medium hover:bg-muted">My applications</Link><ApplicantSignIn onSuccess={auth.accept} label="Sign in"/></>}</nav>
    </div></header>
    <section className="relative overflow-hidden border-b border-border/70 bg-card"><div className="pointer-events-none absolute -right-28 -top-32 h-96 w-96 rounded-full bg-primary/10 blur-3xl"/><div className="pointer-events-none absolute -bottom-44 left-1/4 h-80 w-80 rounded-full bg-accent/20 blur-3xl"/><div className="relative mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
      <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-bold uppercase tracking-[.13em] text-primary"><BriefcaseBusiness className="h-3.5 w-3.5"/>Make a difference</p><h1 className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl">Bring your skills.<br/><span className="text-primary">Help learners thrive.</span></h1><p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">Join a thoughtful community of tutors, builders, and supporters expanding access to joyful language learning.</p>
      <div className="mt-9 grid max-w-4xl gap-3 rounded-2xl border border-border/80 bg-background/90 p-3 shadow-lg shadow-primary/5 sm:grid-cols-[1.4fr_1fr_1fr]"><label className="flex min-h-12 items-center gap-3 rounded-xl px-3"><Search className="h-4 w-4 shrink-0 text-muted-foreground"/><input aria-label="Search roles" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search roles or keywords" className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"/></label><FilterSelect label="Team" value={team} options={['All teams', ...teams]} onChange={setTeam}/><FilterSelect label="Type" value={type} options={['All types', 'Volunteer', 'Paid', 'Internship']} onChange={setType}/></div>
      <p className="mt-5 text-sm text-muted-foreground"><strong className="text-foreground">{visible.length}</strong> open {visible.length === 1 ? 'role' : 'roles'}{search || team !== 'All teams' || type !== 'All types' ? ' matching your filters' : ''}</p>
    </div></section>
    <section className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">{groups.length ? groups.map(([name, rows]) => <div key={name} className="mb-10"><div className="mb-4 flex items-center gap-3"><h2 className="text-lg font-bold">{name}</h2><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">{rows.length}</span><div className="h-px flex-1 bg-border"/></div><div className="space-y-3">{rows.map(job => <Link key={job.id} to="/jobs/$id" params={{ id: job.id }} className="group flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md sm:flex-row sm:items-center sm:justify-between sm:px-6"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold group-hover:text-primary">{job.title}</h3><span className="rounded-full bg-accent/20 px-2.5 py-0.5 text-[11px] font-semibold text-secondary">{job.jobType}</span></div><p className="mt-1 text-sm text-muted-foreground">{job.location}{job.commitment ? ` · ${job.commitment}` : ''}{job.summary ? ` · ${job.summary}` : ''}</p></div><span className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-semibold transition group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">Apply<ArrowUpRight className="h-4 w-4"/></span></Link>)}</div></div>) : <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center"><Search className="mx-auto h-7 w-7 text-muted-foreground"/><h2 className="mt-4 text-lg font-semibold">No roles match those filters</h2><p className="mt-1 text-sm text-muted-foreground">Try a different search or clear one of the filters.</p><button onClick={() => { setSearch(''); setTeam('All teams'); setType('All types'); }} className="mt-5 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Clear filters</button></div>}</section>
    <footer className="border-t border-border/70 bg-card"><div className="mx-auto flex max-w-7xl flex-col justify-between gap-3 px-5 py-7 text-sm text-muted-foreground sm:flex-row sm:px-8"><span>Curious, kind, and learner-first. That’s TrueLearners.</span><Link to="/admin" className="hover:text-foreground">Hiring team sign in</Link></div></footer>
  </main>;
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <label className="relative flex min-h-12 items-center rounded-xl border border-border bg-card px-3 text-sm"><span className="mr-2 text-xs text-muted-foreground">{label}</span><select aria-label={label} value={value} onChange={event => onChange(event.target.value)} className="w-full appearance-none bg-transparent pr-6 font-medium outline-none">{options.map(option => <option key={option}>{option}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-muted-foreground"/></label>;
}
