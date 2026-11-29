import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, auth } from './lib/api';
import { useReminderPoller } from './lib/notifications';
import { useToasts, Toasts } from './components/Toasts';
import SignIn from './components/SignIn';
import VoiceConsole from './components/VoiceConsole';
import ProposalCard from './components/ProposalCard';
import Digest from './components/Digest';
import StudyPlanner from './components/StudyPlanner';
import Settings from './components/Settings';
import TaskCard from './components/TaskCard';
import { CATEGORY_STYLE } from './lib/format';
import { SparkIcon, BookIcon, SettingsIcon, CalendarIcon } from './components/Icons';

const TABS = [
  { id: 'today', label: 'Today', Icon: SparkIcon },
  { id: 'all', label: 'Everything', Icon: CalendarIcon },
  { id: 'study', label: 'Revision', Icon: BookIcon },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [tab, setTab] = useState('today');

  const [digest, setDigest] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [proposal, setProposal] = useState(null);
  const [thinking, setThinking] = useState(false);
  const [saving, setSaving] = useState(false);

  const { toasts, push, dismiss } = useToasts();
  const zone = user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  // --- boot --------------------------------------------------------------
  useEffect(() => {
    if (!auth.token) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then(({ user: me }) => setUser(me))
      .catch(() => auth.token = '')
      .finally(() => setBooting(false));
  }, []);

  const refresh = useCallback(async () => {
    if (!auth.token) return;
    try {
      const [d, t] = await Promise.all([api.digest(), api.tasks({ scope: 'all' })]);
      setDigest(d);
      setTasks(t.tasks);
    } catch (err) {
      push(err.message, 'error');
    }
  }, [push]);

  useEffect(() => {
    if (user) refresh();
  }, [user, refresh]);

  useReminderPoller({
    enabled: Boolean(user),
    onReminder: (reminder) => push(`${reminder.title} — ${reminder.label}`, 'reminder', 12000),
  });

  // --- actions -----------------------------------------------------------
  const signIn = async (form) => {
    try {
      setAuthError(null);
      const { token, user: me } = await api.signIn(form);
      auth.token = token;
      setUser(me);
    } catch (err) {
      setAuthError(err.message);
    }
  };

  const interpret = async (transcript) => {
    setThinking(true);
    setProposal(null);
    try {
      const result = await api.interpret({ transcript, channel: 'voice', autoApply: false });
      setProposal(result);
      if (result.intent === 'query') setTab('today');
      if (result.meta?.degraded) {
        push('Gemini is unavailable — used the offline parser.', 'error', 7000);
      }
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setThinking(false);
    }
  };

  const confirm = async (operations) => {
    setSaving(true);
    try {
      const { results } = await api.confirm({ interactionId: proposal.interactionId, operations });
      const ok = results.filter((r) => r.status === 'ok').length;
      const skipped = results.filter((r) => r.status !== 'ok');
      push(`Saved ${ok} item(s).`, 'success');
      for (const s of skipped) push(s.reason || 'One change could not be applied.', 'error');
      setProposal(null);
      await refresh();
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    try {
      await api.discard(proposal.interactionId);
    } catch {
      /* discarding is best-effort */
    }
    setProposal(null);
  };

  const toggleTask = async (task) => {
    const status = task.status === 'done' ? 'pending' : 'done';
    // Optimistic: completion should feel instant.
    setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, status } : t)));
    setDigest((d) =>
      d
        ? {
            ...d,
            today: d.today.map((t) => (t.id === task.id ? { ...t, status } : t)),
            overdue: d.overdue.map((t) => (t.id === task.id ? { ...t, status } : t)),
            upcoming: d.upcoming.map((t) => (t.id === task.id ? { ...t, status } : t)),
          }
        : d
    );
    try {
      await api.updateTask(task.id, { status });
      await refresh();
    } catch (err) {
      push(err.message, 'error');
      await refresh();
    }
  };

  const deleteTask = async (task) => {
    setTasks((list) => list.filter((t) => t.id !== task.id));
    try {
      await api.deleteTask(task.id);
      await refresh();
    } catch (err) {
      push(err.message, 'error');
      await refresh();
    }
  };

  if (booting) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <p className="meta animate-pulse">Loading CampusBuddy…</p>
      </div>
    );
  }

  if (!user) return <SignIn onSignIn={signIn} error={authError} />;

  return (
    <div className="min-h-dvh">
      <Header user={user} tab={tab} onTab={setTab} onSignOut={() => { auth.token = ''; setUser(null); }} />

      <main className="mx-auto max-w-5xl space-y-5 px-4 pb-20 pt-5 sm:px-6">
        {tab !== 'settings' && (
          <VoiceConsole onSubmit={interpret} busy={thinking} degraded={proposal?.meta?.degraded} />
        )}

        {proposal && (
          <ProposalCard
            key={proposal.interactionId}
            proposal={proposal}
            zone={zone}
            busy={saving}
            onConfirm={confirm}
            onDiscard={discard}
          />
        )}

        {tab === 'today' && (
          <Digest digest={digest} zone={zone} onToggle={toggleTask} onDelete={deleteTask} />
        )}
        {tab === 'all' && (
          <AllTasks tasks={tasks} zone={zone} onToggle={toggleTask} onDelete={deleteTask} />
        )}
        {tab === 'study' && (
          <StudyPlanner
            zone={zone}
            onApplied={() => {
              push('Revision sessions added to your planner.', 'success');
              refresh();
            }}
            onError={(m) => push(m, 'error')}
          />
        )}
        {tab === 'settings' && (
          <Settings user={user} onUserChange={setUser} onToast={push} />
        )}
      </main>

      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}

function Header({ user, tab, onTab, onSignOut }) {
  return (
    <header className="sticky top-0 z-40 border-b border-ink-800/80 bg-ink-950/80 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-signal-400 font-display text-base text-ink-950">
            C
          </span>
          <span className="font-display text-lg text-ink-200">CampusBuddy</span>
        </div>

        <nav className="ml-auto flex items-center gap-1">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                tab === id ? 'bg-ink-800 text-ink-200' : 'text-ink-400 hover:text-ink-200'
              }`}
            >
              <Icon size={15} />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={onSignOut}
          className="hidden text-xs text-ink-400 hover:text-ink-200 sm:block"
          title={user.email}
        >
          Sign out
        </button>
      </div>
    </header>
  );
}

const FILTERS = ['all', 'assignment', 'exam', 'project', 'placement', 'club', 'personal'];

function AllTasks({ tasks, zone, onToggle, onDelete }) {
  const [filter, setFilter] = useState('all');
  const [showDone, setShowDone] = useState(false);

  const visible = useMemo(
    () =>
      tasks
        .filter((t) => (filter === 'all' ? true : t.category === filter))
        .filter((t) => (showDone ? true : t.status !== 'done'))
        .sort((a, b) => {
          const aAt = a.startAt || a.dueAt || '9999';
          const bAt = b.startAt || b.dueAt || '9999';
          return String(aAt).localeCompare(String(bAt));
        }),
    [tasks, filter, showDone]
  );

  return (
    <section className="panel p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-xs capitalize transition-colors ${
              filter === f
                ? 'border-signal-400 bg-signal-400/10 text-signal-300'
                : 'border-ink-700 text-ink-400 hover:text-ink-200'
            }`}
          >
            {f === 'all' ? 'All' : CATEGORY_STYLE[f].label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-400">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
            className="accent-signal-400"
          />
          Show completed
        </label>
      </div>

      {visible.length ? (
        <ul className="space-y-2">
          {visible.map((task) => (
            <TaskCard key={task.id} task={task} zone={zone} onToggle={onToggle} onDelete={onDelete} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-ink-800 px-4 py-10 text-center text-sm text-ink-400">
          Nothing here yet. Speak a deadline and it will show up.
        </p>
      )}
    </section>
  );
}
