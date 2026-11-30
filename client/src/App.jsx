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
import { CATEGORY_STYLE, dayHeading, groupByDay } from './lib/format';
import DayMarker from './components/RailMarker';
import { SparkIcon, BookIcon, SettingsIcon, CalendarIcon, MailIcon } from './components/Icons';
import EmailDraftCard from './components/EmailDraftCard';

const EXPLICIT_TIME_RE =
  /\b\d{1,2}(?::\d{2})\b|\b\d{1,2}\s*(?:am|pm)\b|\b(?:noon|midnight|morning|afternoon|evening)\b/i;

const SKIP_TIME_OR_CONFIRM_RE =
  /\b(all day|no (?:due )?time|without(?: the| a)? time|skip(?: the time)?|any ?time|doesn'?t matter|does not matter|don'?t know|idk|not sure|no idea|end of day|eod|default(?: time)?|just add(?: it)?|add it(?: anyway)?|save it|go ahead|confirm|yes|yep|yeah|do it|leave(?: the)? time|forget(?: the)? time|never ?mind(?: the)? time)\b/i;

const CANCEL_UTTERANCE_RE =
  /^(?:cancel|never ?mind|forget it|don'?t add(?: it)?|stop|discard|no thanks|nope)\.?$/i;

function isConfirmOrSkipTimeUtterance(text) {
  const trimmed = text.trim();
  if (!trimmed || EXPLICIT_TIME_RE.test(trimmed)) return false;
  return SKIP_TIME_OR_CONFIRM_RE.test(trimmed);
}

const TABS = [
  { id: 'today', label: 'Today', Icon: SparkIcon },
  { id: 'all', label: 'Everything', Icon: CalendarIcon },
  { id: 'study', label: 'Revision', Icon: BookIcon },
  { id: 'email', label: 'Email', Icon: MailIcon },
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
  const [pendingDraft, setPendingDraft] = useState(null);
  const [degradedMode, setDegradedMode] = useState(false);
  const [conversation, setConversation] = useState([]);
  const [agentTurn, setAgentTurn] = useState(null);
  const [thinking, setThinking] = useState(false);
  const [saving, setSaving] = useState(false);

  const { toasts, push, dismiss } = useToasts();
  const zone = user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  // --- boot --------------------------------------------------------------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthToken = params.get('token');
    const calendarStatus = params.get('calendar');

    if (oauthToken) {
      auth.token = oauthToken;
      window.history.replaceState({}, '', window.location.pathname);
      push('Signed in with Google — Calendar & Gmail connected.', 'success');
    } else if (calendarStatus && calendarStatus !== 'connected' && !auth.token) {
      window.history.replaceState({}, '', window.location.pathname);
      const messages = {
        denied: 'Google sign-in was cancelled.',
        expired: 'That Google sign-in link expired — please try again.',
        no_refresh_token: 'Google did not grant offline access. Please try again and allow all permissions.',
      };
      setAuthError(messages[calendarStatus] || 'Google sign-in failed.');
    }

    if (!auth.token) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then(({ user: me }) => setUser(me))
      .catch(() => auth.token = '')
      .finally(() => setBooting(false));
  }, [push]);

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

  const googleSignIn = async () => {
    try {
      setAuthError(null);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
      const { url } = await api.googleSignIn(timezone);
      window.location.href = url;
    } catch (err) {
      setAuthError(err.message);
    }
  };

  const resetVoiceSession = useCallback(() => {
    setConversation([]);
    setAgentTurn(null);
    setProposal(null);
    setPendingDraft(null);
  }, []);

  const interpret = async (transcript, { fromVoice = false } = {}) => {
    const activeInteraction = pendingDraft || proposal;
    if (activeInteraction && CANCEL_UTTERANCE_RE.test(transcript.trim())) {
      try {
        await api.discard(activeInteraction.interactionId);
      } catch {
        /* discarding is best-effort */
      }
      resetVoiceSession();
      push('Cancelled.', 'info');
      if (fromVoice) {
        setAgentTurn({ id: `cancel-${Date.now()}`, text: 'Cancelled.', expectReply: false });
      }
      return;
    }

    const readyPendingOps =
      pendingDraft?.operations?.length &&
      pendingDraft.operations.every((op) => !op.issues?.some((i) => i.blocking));
    const readyProposalOps =
      proposal &&
      !proposal.applied &&
      proposal.operations?.length &&
      proposal.operations.every((op) => !op.issues?.some((i) => i.blocking));

    if (isConfirmOrSkipTimeUtterance(transcript)) {
      if (readyPendingOps) {
        await confirm(pendingDraft.operations, pendingDraft.interactionId, { fromVoice });
        return;
      }
      if (readyProposalOps) {
        await confirm(proposal.operations, proposal.interactionId, { fromVoice });
        return;
      }
    }

    setThinking(true);
    try {
      const result = await api.interpret({
        transcript,
        channel: fromVoice ? 'voice' : 'text',
        autoApply: true,
        conversation,
      });
      setDegradedMode(Boolean(result.meta?.degraded));

      if (result.meta?.degraded) {
        push('Gemini is unavailable — used the offline parser.', 'error', 7000);
      }

      // Direct seamless add: no Interpret preview card when everything is ready.
      if (result.applied) {
        const skipped = (result.results || []).filter((r) => r.status !== 'ok');
        const okCount = (result.results || []).filter((r) => r.status === 'ok').length;
        if (okCount > 0) push(result.reply || `Saved ${okCount} item(s).`, 'success');
        for (const s of skipped) push(s.reason || 'One change could not be applied.', 'error');

        setProposal(null);
        setPendingDraft(null);
        setConversation([]);
        if (fromVoice) {
          setAgentTurn({
            id: result.interactionId || `${Date.now()}`,
            text: result.reply || 'Added to your calendar.',
            expectReply: false,
          });
        }
        await refresh();
        return;
      }

      // Missing date/time/details: ask one question at a time inside VoiceConsole
      // without showing the Interpret parsing card.
      if (result.needsClarification && result.intent !== 'email_draft' && result.intent !== 'query') {
        const question = result.clarification || 'Could you share a bit more detail?';
        setProposal(null);
        setPendingDraft(result);
        setConversation((prev) => [
          ...prev,
          { role: 'user', text: transcript },
          { role: 'agent', text: question },
        ]);
        if (fromVoice) {
          setAgentTurn({
            id: result.interactionId || `${Date.now()}`,
            text: question,
            expectReply: true,
          });
        }
        return;
      }

      // Email drafts, queries, or non-auto-applied responses
      setProposal(result);
      setPendingDraft(null);
      setConversation([]);

      if (fromVoice) {
        setAgentTurn({
          id: result.interactionId || `${Date.now()}`,
          text: result.reply,
          expectReply: false,
        });
      }

      if (result.intent === 'query') setTab('today');
    } catch (err) {
      push(err.message, 'error');
      if (fromVoice) {
        setAgentTurn({
          id: `err-${Date.now()}`,
          text: err.message || 'Sorry, something went wrong.',
          expectReply: false,
        });
      }
    } finally {
      setThinking(false);
    }
  };

  const confirm = async (operations, interactionIdOverride, { fromVoice = false } = {}) => {
    const id = interactionIdOverride || proposal?.interactionId;
    if (!id) return;
    setSaving(true);
    try {
      const { results } = await api.confirm({ interactionId: id, operations });
      const ok = results.filter((r) => r.status === 'ok').length;
      const skipped = results.filter((r) => r.status !== 'ok');
      const title = operations?.[0]?.patch?.title || results.find((r) => r.task)?.task?.title;
      const summary = title ? `Added ${title} to your calendar.` : `Saved ${ok} item(s).`;
      push(summary, 'success');
      for (const s of skipped) push(s.reason || 'One change could not be applied.', 'error');
      setProposal(null);
      setPendingDraft(null);
      setConversation([]);
      setAgentTurn(
        fromVoice
          ? { id: `confirm-${id}-${Date.now()}`, text: summary, expectReply: false }
          : null
      );
      await refresh();
    } catch (err) {
      push(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const canSkipTime = Boolean(
    pendingDraft?.operations?.length &&
      pendingDraft.operations.every((op) => !op.issues?.some((i) => i.blocking)) &&
      pendingDraft.operations.some((op) => op.issues?.some((i) => i.code === 'missing_time'))
  );

  const skipTimeAndAdd = async () => {
    if (!pendingDraft) return;
    await confirm(pendingDraft.operations, pendingDraft.interactionId);
  };

  const discard = async () => {
    try {
      await api.discard(proposal.interactionId);
    } catch {
      /* discarding is best-effort */
    }
    setProposal(null);
    setPendingDraft(null);
    setConversation([]);
    setAgentTurn(null);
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

  const updateTask = async (task, patch) => {
    try {
      await api.updateTask(task.id, patch);
      push('Updated.', 'success');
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
        <p className="meta animate-pulse">Loading Cagent…</p>
      </div>
    );
  }

  if (!user) return <SignIn onSignIn={signIn} onGoogleSignIn={googleSignIn} error={authError} />;

  return (
    <div className="min-h-dvh">
      <Header user={user} tab={tab} onTab={setTab} onSignOut={() => { auth.token = ''; setUser(null); }} />

      <main className="mx-auto max-w-5xl space-y-7 px-4 pb-24 pt-6 sm:px-6">
        {tab !== 'settings' && tab !== 'email' && (
          <VoiceConsole
            onSubmit={interpret}
            busy={thinking}
            degraded={degradedMode}
            agentTurn={agentTurn}
            conversation={conversation}
            canSkipTime={canSkipTime}
            onSkipTime={skipTimeAndAdd}
            onResetSession={resetVoiceSession}
          />
        )}

        {proposal && (
          <ProposalCard
            key={proposal.interactionId}
            proposal={proposal}
            zone={zone}
            busy={saving}
            onConfirm={confirm}
            onDiscard={discard}
            onToast={push}
          />
        )}

        {tab === 'today' && (
          <Digest digest={digest} zone={zone} onToggle={toggleTask} onUpdate={updateTask} onDelete={deleteTask} />
        )}
        {tab === 'all' && (
          <AllTasks tasks={tasks} zone={zone} onToggle={toggleTask} onUpdate={updateTask} onDelete={deleteTask} />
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
        {tab === 'email' && <EmailDraftCard standalone onToast={push} />}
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
    <header className="night sticky top-0 z-40">
      <div className="mx-auto flex max-w-5xl items-center gap-5 px-4 sm:px-6">
        {/* A wordmark, not an app icon. The only device is the full stop. */}
        <div className="py-3.5 text-[19px] font-extrabold leading-none tracking-[-0.04em] text-cream">
          Cagent<span className="text-lilac-200">.</span>
        </div>

        {/* The active tab is marked where the header meets the page, so the
            navigation reads as part of the surface below it. */}
        <nav className="ml-auto flex items-center">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`relative flex items-center gap-2 px-3 py-4 text-sm font-medium transition-colors
                after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:transition-colors ${
                  tab === id
                    ? 'text-cream after:bg-lilac-200'
                    : 'text-cream/55 after:bg-transparent hover:text-cream'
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
          className="hidden py-3.5 text-[13px] text-cream/55 transition-colors hover:text-cream sm:block"
          title={user.email}
        >
          Sign out
        </button>
      </div>
    </header>
  );
}

const FILTERS = ['all', 'assignment', 'exam', 'project', 'placement', 'club', 'personal'];

function AllTasks({ tasks, zone, onToggle, onUpdate, onDelete }) {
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

  const days = useMemo(() => groupByDay(visible, zone), [visible, zone]);

  return (
    <section className="panel p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-ink-700 pb-4">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-[13px] transition-colors ${
              filter === f
                ? 'border-signal-400/60 bg-signal-400/10 text-signal-300'
                : 'border-ink-800 text-ink-400 hover:border-ink-600 hover:text-ink-200'
            }`}
          >
            {f === 'all' ? 'Everything' : CATEGORY_STYLE[f].label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-[13px] text-ink-400">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(e) => setShowDone(e.target.checked)}
            className="size-3.5 accent-signal-400"
          />
          Show completed
        </label>
      </div>

      {visible.length ? (
        <div className="rail">
          {days.map(([day, items], index) => (
            <section key={day}>
              <DayMarker heading={dayHeading(day, zone)} count={items.length} first={index === 0} />
              <ul>
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    zone={zone}
                    onToggle={onToggle}
                    onUpdate={onUpdate}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-ink-600 px-6 py-12 text-center text-[15px] text-ink-400">
          {filter === 'all'
            ? 'Nothing here yet. Say a deadline out loud and it will show up.'
            : `No ${CATEGORY_STYLE[filter].label.toLowerCase()} items.`}
        </p>
      )}
    </section>
  );
}
