import { useState } from 'react';
import { MicIcon, BrandMark } from './Icons';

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
    <main className="mx-auto flex min-h-dvh max-w-5xl items-center px-5 py-12">
      <div className="grid w-full gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <div className="mb-6 flex items-center gap-3">
            <BrandMark size={34} />
            <span className="font-display text-2xl tracking-tight text-ink-200">
              C<span className="text-signal-400">agent</span>
            </span>
            <span className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-ink-700 px-2.5 py-0.5">
              <span className="size-1.5 rounded-full bg-signal-400" />
              <span className="meta">Voice-first planner</span>
            </span>
          </div>
          <h1 className="font-display text-5xl leading-[1.05] text-ink-200 sm:text-6xl">
            Your college life,
            <br />
            <em className="text-signal-400">just a conversation away.</em>
          </h1>
          <p className="mt-5 max-w-md text-ink-300">
            Say what is due. Cagent works out the date, the subject and the reminders, then
            puts it in your planner and your calendar.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-ink-400">
            {[
              '“My DBMS assignment is due this Friday”',
              '“Placement interview tomorrow at 10 am”',
              '“I finished the mini project report”',
            ].map((line) => (
              <li key={line} className="flex items-center gap-3">
                <MicIcon size={15} className="text-signal-500" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        <form onSubmit={submit} className="panel space-y-4 p-6">
          <div>
            <h2 className="font-display text-2xl text-ink-200">Start planning</h2>
            <p className="mt-1 text-sm text-ink-400">
              Sign in with Google to connect your planner, Calendar, and Gmail Drafts automatically.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={googleBusy || busy}
            className="flex w-full items-center justify-center gap-3 rounded-xl border border-ink-600 bg-ink-800/80 px-4 py-2.5 text-sm font-medium text-ink-200 transition hover:border-signal-400/60 hover:bg-ink-800 disabled:opacity-50"
          >
            <GoogleLogo />
            {googleBusy ? 'Connecting Google…' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-ink-800" />
            <span className="meta">or use email</span>
            <div className="h-px flex-1 bg-ink-800" />
          </div>

          <label className="block">
            <span className="meta">Name</span>
            <input
              className="field mt-1"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Mayuk"
            />
          </label>

          <label className="block">
            <span className="meta">College email</span>
            <input
              className="field mt-1"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@college.edu"
            />
          </label>

          <label className="block">
            <span className="meta">College (optional)</span>
            <input
              className="field mt-1"
              value={form.college}
              onChange={(e) => setForm({ ...form, college: e.target.value })}
              placeholder="Scaler School of Technology"
            />
          </label>

          {error && <p className="text-sm text-ember-400">{error}</p>}

          <button type="submit" className="btn-primary w-full" disabled={busy || googleBusy}>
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
