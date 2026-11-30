import { DateTime } from 'luxon';

export const dt = (value, zone) =>
  value ? DateTime.fromISO(typeof value === 'string' ? value : value.toISOString(), { zone }) : null;

export function anchorOf(task) {
  return task.startAt || task.dueAt || null;
}

/** "due today 11:59 pm", "Tue 2 Dec, 10:00 am", "3 days overdue". */
export function whenLabel(task, zone) {
  const value = anchorOf(task);
  if (!value) return 'no date';

  const when = dt(value, zone);
  const now = DateTime.now().setZone(zone);
  const days = Math.round(when.startOf('day').diff(now.startOf('day'), 'days').days);
  const isDeadline = task.kind === 'deadline' || (!task.startAt && task.dueAt);
  const endOfDay = when.hour === 23 && when.minute === 59;

  let day;
  if (days === 0) day = 'today';
  else if (days === 1) day = 'tomorrow';
  else if (days === -1) day = 'yesterday';
  else if (days < -1) day = `${-days} days ago`;
  else if (days < 7) day = when.toFormat('cccc');
  else day = when.toFormat('ccc d LLL');

  if (task.allDay && !isDeadline) return `${day} · all day`;
  const time = endOfDay ? '' : ` ${when.toFormat('h:mm a').toLowerCase()}`;
  return `${isDeadline ? 'due ' : ''}${day}${time}`;
}

export function isOverdue(task, zone) {
  const value = anchorOf(task);
  if (!value || task.status === 'done' || task.status === 'cancelled') return false;
  return dt(value, zone) < DateTime.now().setZone(zone);
}

/** "in 3 hours", "in 2 days", "25 minutes ago". */
export function countdown(value, zone) {
  if (!value) return '';
  const when = dt(value, zone);
  const diff = when.diff(DateTime.now().setZone(zone));
  const minutes = diff.as('minutes');
  if (Math.abs(minutes) < 60) return `${Math.round(Math.abs(minutes))} min ${minutes < 0 ? 'ago' : 'away'}`;
  return when.toRelative({ base: DateTime.now().setZone(zone) });
}

export const CATEGORY_STYLE = {
  assignment: { label: 'Assignment', cls: 'border-sky-cool/40 text-sky-cool bg-sky-cool/10' },
  exam: { label: 'Exam', cls: 'border-ember-500/40 text-ember-400 bg-ember-500/10' },
  project: { label: 'Project', cls: 'border-violet-400/40 text-violet-400 bg-violet-500/10' },
  placement: { label: 'Placement', cls: 'border-signal-400/40 text-signal-400 bg-signal-400/10' },
  club: { label: 'Club', cls: 'border-pink-400/40 text-pink-300 bg-pink-400/10' },
  class: { label: 'Class', cls: 'border-ink-600 text-ink-300 bg-ink-800' },
  personal: { label: 'Personal', cls: 'border-emerald-400/40 text-emerald-300 bg-emerald-400/10' },
  other: { label: 'Other', cls: 'border-ink-600 text-ink-300 bg-ink-800' },
};

export const PRIORITY_STYLE = {
  critical: 'bg-ember-500',
  high: 'bg-signal-400',
  medium: 'bg-ink-400',
  low: 'bg-ink-600',
};

export function minutesLabel(minutes) {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
