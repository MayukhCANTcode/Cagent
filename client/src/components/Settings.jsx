import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { CalendarIcon, BellIcon, CheckIcon } from './Icons';
import { requestNotificationPermission, notificationsSupported } from '../lib/notifications';

export default function Settings({ user, onUserChange, onToast }) {
  const [calendar, setCalendar] = useState(null);
  const [prefs, setPrefs] = useState(user.preferences);
  const [saving, setSaving] = useState(false);
  const [permission, setPermission] = useState(
    notificationsSupported() ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    api.calendarStatus().then(setCalendar).catch(() => setCalendar({ available: false }));
  }, []);

  // The OAuth callback lands back here with a status in the query string.
  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('calendar');
    if (!status) return;
    const message = {
      connected: 'Google Calendar connected.',
      denied: 'Calendar access was declined.',
      expired: 'That consent link expired — try again.',
      no_refresh_token: 'Google did not return a refresh token. Revoke access and retry.',
    }[status];
    if (message) onToast?.(message, status === 'connected' ? 'success' : 'error');
    window.history.replaceState({}, '', window.location.pathname);
    api.calendarStatus().then(setCalendar).catch(() => {});
  }, [onToast]);

  const connect = async () => {
    try {
      const { url } = await api.calendarConnect();
      window.location.href = url;
    } catch (err) {
      onToast?.(err.message, 'error');
    }
  };

  const savePrefs = async () => {
    setSaving(true);
    try {
      const { user: updated } = await api.updateMe({ preferences: prefs });
      onUserChange(updated);
      onToast?.('Preferences saved.', 'success');
    } catch (err) {
      onToast?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const setWindow = (index, field, value) =>
    setPrefs((p) => ({
      ...p,
      studyWindows: p.studyWindows.map((w, i) => (i === index ? { ...w, [field]: value } : w)),
    }));

  return (
    <div className="space-y-5">
      <section className="panel p-5">
        <div className="flex items-start gap-3">
          <CalendarIcon size={20} className="mt-0.5 text-sky-cool" />
          <div className="flex-1">
            <h3 className="font-display text-xl text-ink-200">Google Account (Calendar & Gmail)</h3>
            {!calendar ? (
              <p className="mt-1 text-sm text-ink-400">Checking…</p>
            ) : !calendar.available ? (
              <p className="mt-1 text-sm text-ink-400">
                Not configured on this server. Add <code className="font-mono text-xs">GOOGLE_CLIENT_ID</code>{' '}
                and <code className="font-mono text-xs">GOOGLE_CLIENT_SECRET</code> to enable Calendar sync & Gmail drafts.
              </p>
            ) : calendar.connected ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="chip border-signal-400/40 bg-signal-400/10 text-signal-400">
                  <CheckIcon size={12} /> Calendar & Gmail connected
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={async () => {
                    const { synced, failures } = await api.calendarSync();
                    onToast?.(
                      `Synced ${synced} item(s) to Google Calendar.`,
                      failures?.length && synced === 0 ? 'error' : 'success'
                    );
                    if (failures?.length) {
                      onToast?.(`Calendar sync error: ${failures[0].error}`, 'error');
                    }
                  }}
                >
                  Sync everything
                </button>
                <button
                  type="button"
                  className="btn-quiet"
                  onClick={async () => {
                    await api.calendarDisconnect();
                    setCalendar({ ...calendar, connected: false });
                  }}
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <>
                <p className="mt-1 text-sm text-ink-400">
                  Mirror every deadline and event into your own calendar.
                </p>
                <button type="button" className="btn-primary mt-3" onClick={connect}>
                  Connect calendar
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="panel p-5">
        <div className="flex items-start gap-3">
          <BellIcon size={20} className="mt-0.5 text-signal-400" />
          <div className="flex-1">
            <h3 className="font-display text-xl text-ink-200">Notifications</h3>
            <p className="mt-1 text-sm text-ink-400">
              {permission === 'granted'
                ? 'Browser notifications are on. Reminders fire while a tab is open.'
                : permission === 'denied'
                  ? 'Blocked in your browser. In-app reminders still appear.'
                  : 'Allow notifications so reminders reach you outside the tab.'}
            </p>
            {permission !== 'granted' && permission !== 'unsupported' && (
              <button
                type="button"
                className="btn-ghost mt-3"
                onClick={async () => setPermission(await requestNotificationPermission())}
              >
                Enable notifications
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="panel p-5">
        <h3 className="font-display text-xl text-ink-200">When you study</h3>
        <p className="mt-1 text-sm text-ink-400">
          The revision planner only schedules inside these windows, and never on top of something
          already in your planner.
        </p>

        <div className="mt-4 space-y-3">
          {prefs.studyWindows.map((window, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="meta w-16">Window {i + 1}</span>
              <input
                type="time"
                className="field w-auto font-mono text-xs"
                value={window.start}
                onChange={(e) => setWindow(i, 'start', e.target.value)}
              />
              <span className="text-ink-400">to</span>
              <input
                type="time"
                className="field w-auto font-mono text-xs"
                value={window.end}
                onChange={(e) => setWindow(i, 'end', e.target.value)}
              />
              <button
                type="button"
                className="btn-quiet ml-auto"
                onClick={() =>
                  setPrefs((p) => ({ ...p, studyWindows: p.studyWindows.filter((_, j) => j !== i) }))
                }
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost"
            onClick={() =>
              setPrefs((p) => ({ ...p, studyWindows: [...p.studyWindows, { start: '20:00', end: '22:00' }] }))
            }
          >
            Add window
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-ink-800 pt-4">
          <label className="flex items-center gap-2">
            <span className="meta">Class hours</span>
            <input
              type="time"
              className="field w-auto font-mono text-xs"
              value={prefs.classHours.start}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, classHours: { ...p.classHours, start: e.target.value } }))
              }
            />
            <input
              type="time"
              className="field w-auto font-mono text-xs"
              value={prefs.classHours.end}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, classHours: { ...p.classHours, end: e.target.value } }))
              }
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="meta">Default reminder</span>
            <input
              type="number"
              min="0"
              className="field w-24 font-mono text-xs"
              value={prefs.defaultReminderLeadMinutes}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, defaultReminderLeadMinutes: Number(e.target.value) }))
              }
            />
            <span className="meta">min before</span>
          </label>
          <button type="button" className="btn-primary ml-auto" onClick={savePrefs} disabled={saving}>
            {saving ? 'Saving…' : 'Save preferences'}
          </button>
        </div>
      </section>

      <section className="panel p-5">
        <h3 className="font-display text-xl text-ink-200">Account</h3>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="meta">Name</dt><dd className="text-ink-200">{user.name}</dd></div>
          <div><dt className="meta">Email</dt><dd className="text-ink-200">{user.email}</dd></div>
          <div><dt className="meta">College</dt><dd className="text-ink-200">{user.college || '—'}</dd></div>
          <div><dt className="meta">Timezone</dt><dd className="text-ink-200">{user.timezone}</dd></div>
        </dl>
      </section>
    </div>
  );
}
