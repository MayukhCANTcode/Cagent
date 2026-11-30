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

/**
 * The time shown in the rail gutter: the hour this lands on, or a dash when
 * the item floats. Deadlines set at the end of the day are shown as the day's
 * edge rather than a precise-looking 11:59.
 */
export function railTime(task, zone) {
  const value = anchorOf(task);
  if (!value) return '—';
  const when = dt(value, zone);
  if (task.allDay) return 'all day';
  if (when.hour === 23 && when.minute === 59) return 'end of day';
  return when.toFormat('HH:mm');
}

/** Groups a flat list into day buckets, in order, for the rail's day markers. */
export function groupByDay(tasks, zone) {
  const groups = new Map();
  for (const task of tasks) {
    const value = anchorOf(task);
    const key = value ? dt(value, zone).toISODate() : 'unscheduled';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  }
  return [...groups.entries()];
}

/** "Today", "Tomorrow", "Friday", "Mon 8 Dec" — for a day marker on the rail. */
export function dayHeading(isoDate, zone) {
  if (isoDate === 'unscheduled') return 'No date yet';
  const day = DateTime.fromISO(isoDate, { zone });
  const now = DateTime.now().setZone(zone);
  const diff = Math.round(day.startOf('day').diff(now.startOf('day'), 'days').days);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return day.toFormat('cccc');
  return day.toFormat('ccc d LLL');
}

/*
  Tinted labels in the Scaler manner: a pale wash, a hairline a shade deeper,
  and text dark enough to read at 11px. Five hues carry the academic
  categories and the rest stay grey — a different colour for every category
  turns a list into a rainbow and stops any one of them meaning anything.
*/
export const CATEGORY_STYLE = {
  assignment: { label: 'Assignment', cls: 'border-[#c3d6ff] bg-[#e6eeff] text-[#0b4acc]' },
  exam: { label: 'Exam', cls: 'border-[#ffc8d1] bg-[#ffe6ea] text-[#c32a44]' },
  project: { label: 'Project', cls: 'border-[#dec9f8] bg-[#f0e6fd] text-[#6b4fa8]' },
  placement: { label: 'Placement', cls: 'border-[#f8d6ac] bg-[#fdecd7] text-[#9a5a12]' },
  club: { label: 'Club', cls: 'border-[#bfe2cf] bg-[#e3f3ea] text-[#19704a]' },
  class: { label: 'Class', cls: 'border-ink-700 bg-ink-850 text-ink-400' },
  personal: { label: 'Personal', cls: 'border-ink-700 bg-ink-850 text-ink-400' },
  other: { label: 'Other', cls: 'border-ink-700 bg-ink-850 text-ink-400' },
};

export function minutesLabel(minutes) {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
