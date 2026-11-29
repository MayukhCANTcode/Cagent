import { useState } from 'react';
import { MicIcon } from './Icons';

export default function SignIn({ onSignIn, error }) {
  const [form, setForm] = useState({ name: '', email: '', college: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onSignIn({
      ...form,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    });
    setBusy(false);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl items-center px-5 py-12">
      <div className="grid w-full gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-ink-700 px-3 py-1">
            <span className="size-1.5 rounded-full bg-signal-400" />
            <span className="meta">Voice-first student planner</span>
          </div>
          <h1 className="font-display text-5xl leading-[1.05] text-ink-200 sm:text-6xl">
            Your college life,
            <br />
            <em className="text-signal-400">just a conversation away.</em>
          </h1>
          <p className="mt-5 max-w-md text-ink-300">
            Say what is due. CampusBuddy works out the date, the subject and the reminders, then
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
            <p className="mt-1 text-sm text-ink-400">No password. Your planner is tied to this email.</p>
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

          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? 'Setting up…' : 'Enter CampusBuddy'}
          </button>
        </form>
      </div>
    </main>
  );
}
