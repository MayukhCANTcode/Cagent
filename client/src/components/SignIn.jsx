import { useState } from 'react';
import { MicIcon } from './Icons';

export default function SignIn({ onSignIn, onGoogleSignIn, error }) {
  const [form, setForm] = useState({ name: '', email: '', college: '' });
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onSignIn({
      ...form,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    });
    setBusy(false);
  };

  const handleGoogle = async () => {
    if (!onGoogleSignIn) return;
    setGoogleBusy(true);
    await onGoogleSignIn();
    setGoogleBusy(false);
  };

  return (
    <main className="night min-h-dvh">
      <div className="mx-auto grid max-w-5xl items-center gap-12 px-5 py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
        <div>
          <div className="mb-10 flex items-baseline gap-3 text-cream">
            <span className="text-[22px] font-extrabold leading-none tracking-[-0.04em]">
              Cagent<span className="text-lilac-200">.</span>
            </span>
            <span className="text-cream/30">×</span>
            <span className="text-[15px] text-cream/55">Scaler School of Technology</span>
          </div>

          {/* Sans for the instruction, italic serif for the promise. */}
          <h1 className="text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.035em] text-cream sm:text-[3.5rem]">
            Your college runs
            <br />
            on deadlines.
            <br />
            <span className="serif-accent-light font-normal tracking-normal">Just say them.</span>
          </h1>

          <p className="mt-7 max-w-[44ch] text-[15px] leading-7 text-cream/70">
            Speak a deadline and Cagent works out the date, the subject and the reminders, then puts
            it in your planner and your Google Calendar.
          </p>

          {/*
            The product's one real trick, shown rather than claimed: the
            sentence on top, the thing it becomes underneath.
          */}
          <figure className="mt-10 max-w-md">
            <blockquote className="flex items-start gap-3">
              <MicIcon size={18} className="mt-1.5 shrink-0 text-lilac-200" />
              <p className="font-display text-[26px] italic leading-tight text-lilac-200">
                “My DBMS assignment is due this Friday”
              </p>
            </blockquote>
            <figcaption className="ml-2.5 border-l border-cream/20 pb-1 pl-6 pt-4">
              <div className="flex items-baseline gap-3">
                <span className="tabular text-[13px] text-cream/50">end of day</span>
                <span className="text-[15px] font-semibold text-cream">Submit DBMS assignment</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <span className="chip border-[#c3d6ff]/40 bg-[#c3d6ff]/15 text-[#c3d6ff]">
                  Assignment
                </span>
                <span className="text-[13px] text-cream/50">Friday, 11:59 pm</span>
                <span className="text-[13px] text-cream/50">2 reminders</span>
              </div>
            </figcaption>
          </figure>

          <dl className="mt-10 flex flex-wrap gap-x-8 gap-y-4 border-t border-cream/15 pt-6">
            {[
              ['Voice in', 'Wispr Flow'],
              ['Understood by', 'Gemini'],
              ['Lands in', 'Google Calendar'],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="label-light">{term}</dt>
                <dd className="mt-1 text-[15px] font-semibold text-cream">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-ink-900 p-6 shadow-2xl shadow-black/40">
          <div>
            <h2 className="text-xl font-semibold text-ink-200">Start planning</h2>
            <p className="mt-1 text-sm text-ink-400">
              Sign in with Google to connect your planner, Calendar, and Gmail Drafts automatically.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={googleBusy || busy}
            className="flex w-full items-center justify-center gap-3 rounded-full border border-ink-600 bg-white px-4 py-2.5 text-sm font-medium text-ink-200 transition hover:border-signal-400 hover:bg-ink-850 disabled:opacity-50"
          >
            <GoogleLogo />
            {googleBusy ? 'Connecting Google…' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-ink-800" />
            <span className="label">or use email</span>
            <div className="h-px flex-1 bg-ink-800" />
          </div>

          <label className="block">
            <span className="label">Name</span>
            <input
              className="field mt-1.5"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Mayuk"
            />
          </label>

          <label className="block">
            <span className="label">College email</span>
            <input
              className="field mt-1.5"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@college.edu"
            />
          </label>

          <label className="block">
            <span className="label">College (optional)</span>
            <input
              className="field mt-1.5"
              value={form.college}
              onChange={(e) => setForm({ ...form, college: e.target.value })}
              placeholder="Scaler School of Technology"
            />
          </label>

          {error && <p className="text-sm text-ember-400">{error}</p>}

          <button type="submit" className="btn-primary w-full py-2.5" disabled={busy || googleBusy}>
            {busy ? 'Setting up…' : 'Enter Cagent'}
          </button>
        </form>
      </div>
    </main>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.9C6.2 7.2 8.9 5 12 5Z"
      />
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7Z"
      />
      <path
        fill="#FBBC05"
        d="M5.3 14.7c-.2-.8-.4-1.7-.4-2.7s.2-1.9.4-2.7L1.6 6.4C.6 8.1 0 10 0 12s.6 3.9 1.6 5.6l3.7-2.9Z"
      />
      <path
        fill="#34A853"
        d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.9C3.5 20.4 7.4 23 12 23Z"
      />
    </svg>
  );
}
