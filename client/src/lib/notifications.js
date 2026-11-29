import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const POLL_MS = 60_000;

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission() {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

/**
 * Poll for reminders that have come due and surface them.
 *
 * The server marks each reminder sent as it hands it over, so a student with
 * four tabs open gets one notification, not four. In-app toasts are shown
 * regardless of OS permission — a denied permission should not mean a silently
 * missed deadline.
 */
export function useReminderPoller({ enabled, onReminder }) {
  const [permission, setPermission] = useState(
    notificationsSupported() ? Notification.permission : 'unsupported'
  );
  const onReminderRef = useRef(onReminder);
  onReminderRef.current = onReminder;

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const tick = async () => {
      if (document.hidden) return;
      try {
        const { due } = await api.dueReminders();
        if (cancelled || !due?.length) return;
        for (const reminder of due) {
          onReminderRef.current?.(reminder);
          if (notificationsSupported() && Notification.permission === 'granted') {
            const n = new Notification(reminder.title, {
              body: `${reminder.label} · ${reminder.category}`,
              tag: `${reminder.taskId}-${reminder.label}`,
              icon: '/favicon.svg',
            });
            n.onclick = () => {
              window.focus();
              n.close();
            };
          }
        }
      } catch {
        /* a failed poll is not worth interrupting the student over */
      }
    };

    tick();
    const id = setInterval(tick, POLL_MS);
    const onVisible = () => !document.hidden && tick();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);

  return {
    permission,
    request: async () => setPermission(await requestNotificationPermission()),
  };
}
