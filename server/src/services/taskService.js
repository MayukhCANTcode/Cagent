import { DateTime } from 'luxon';
import { Task } from '../models/Task.js';
import { nowIn } from '../ai/temporal.js';
import { syncTaskToCalendar, removeFromCalendar } from './calendarService.js';

/**
 * Commit a confirmed plan. Operations are applied in order and each result is
 * reported individually: one bad reference should not cost the student the
 * other three things they just said.
 */
export async function applyPlan({ user, plan, transcript }) {
  const results = [];
  const now = nowIn(user.timezone);

  for (const op of plan.operations || []) {
    try {
      if (op.issues?.some((i) => i.blocking)) {
        results.push({ op: op.op, status: 'skipped', reason: op.issues.find((i) => i.blocking).message });
        continue;
      }

      if (op.op === 'create') {
        const task = await Task.create({
          ...op.patch,
          user: user._id,
          source: {
            channel: plan.channel || 'voice',
            transcript,
            confidence: plan.confidence,
            model: plan.meta?.model || 'heuristic',
          },
        });
        await syncTaskToCalendar(user, task).catch((e) =>
          console.error('[calendar] sync failed:', e.message)
        );
        results.push({ op: 'create', status: 'ok', task: task.toJSON() });
        continue;
      }

      if (!op.targetId) {
        results.push({ op: op.op, status: 'skipped', reason: 'No matching item.' });
        continue;
      }

      const task = await Task.findOne({ _id: op.targetId, user: user._id });
      if (!task) {
        results.push({ op: op.op, status: 'skipped', reason: 'Item no longer exists.' });
        continue;
      }

      Object.assign(task, op.patch);
      if (op.patch?.status === 'done') task.completedAt = now.toJSDate();
      // Rescheduling invalidates reminders that already fired or now sit in the past.
      if (op.patch?.dueAt || op.patch?.startAt) {
        task.reminders = task.reminders.filter((r) => r.at > now.toJSDate() && !r.sent);
      }
      await task.save();

      if (task.status === 'cancelled') {
        await removeFromCalendar(user, task).catch(() => {});
      } else {
        await syncTaskToCalendar(user, task).catch((e) =>
          console.error('[calendar] sync failed:', e.message)
        );
      }

      results.push({ op: op.op, status: 'ok', task: task.toJSON() });
    } catch (err) {
      results.push({ op: op.op, status: 'error', reason: err.message });
    }
  }

  return results;
}

/** Translate a query scope into a Mongo filter. */
export function scopeToRange(scope, now, { from, to } = {}) {
  switch (scope) {
    case 'today':
      return { start: now.startOf('day'), end: now.endOf('day') };
    case 'tomorrow':
      return { start: now.plus({ days: 1 }).startOf('day'), end: now.plus({ days: 1 }).endOf('day') };
    case 'this_week':
      return { start: now.startOf('day'), end: now.endOf('week') };
    case 'next_week':
      return {
        start: now.startOf('week').plus({ weeks: 1 }),
        end: now.startOf('week').plus({ weeks: 1, days: 6 }).endOf('day'),
      };
    case 'overdue':
      return { start: now.minus({ months: 6 }), end: now };
    case 'range':
      return {
        start: from ? DateTime.fromISO(from, { zone: now.zoneName }) : now.startOf('day'),
        end: to ? DateTime.fromISO(to, { zone: now.zoneName }) : now.plus({ days: 7 }).endOf('day'),
      };
    default:
      return { start: now.minus({ days: 30 }), end: now.plus({ days: 90 }) };
  }
}

export async function queryTasks({ user, scope = 'today', from, to, category, course }) {
  const now = nowIn(user.timezone);
  const range = scopeToRange(scope, now, { from, to });

  const filter = {
    user: user._id,
    status: scope === 'overdue' ? { $in: ['pending', 'in_progress'] } : { $ne: 'cancelled' },
    $or: [
      { dueAt: { $gte: range.start.toJSDate(), $lte: range.end.toJSDate() } },
      { startAt: { $gte: range.start.toJSDate(), $lte: range.end.toJSDate() } },
    ],
  };
  if (category) filter.category = category;
  if (course) filter.course = new RegExp(course, 'i');

  const tasks = await Task.find(filter).sort({ startAt: 1, dueAt: 1 }).lean();
  return tasks.map((t) => ({ ...t, id: String(t._id) }));
}

const URGENCY_WEIGHT = { critical: 100, high: 60, medium: 30, low: 10 };

/**
 * The daily brief.
 *
 * Ordering is by a single score rather than by time, because "what should I do
 * now" is not the same question as "what happens next": a fixed-time event
 * always outranks flexible work, and an overdue submission outranks a task due
 * next week however calm the calendar looks.
 */
export async function buildDigest(user) {
  const now = nowIn(user.timezone);
  const endOfDay = now.endOf('day');

  const [todayTasks, overdue, upcoming] = await Promise.all([
    Task.find({
      user: user._id,
      status: { $in: ['pending', 'in_progress'] },
      $or: [
        { dueAt: { $gte: now.startOf('day').toJSDate(), $lte: endOfDay.toJSDate() } },
        { startAt: { $gte: now.startOf('day').toJSDate(), $lte: endOfDay.toJSDate() } },
      ],
    }).lean(),
    Task.find({
      user: user._id,
      status: { $in: ['pending', 'in_progress'] },
      dueAt: { $lt: now.startOf('day').toJSDate() },
    })
      .sort({ dueAt: 1 })
      .limit(10)
      .lean(),
    Task.find({
      user: user._id,
      status: { $in: ['pending', 'in_progress'] },
      $or: [
        { dueAt: { $gt: endOfDay.toJSDate(), $lte: now.plus({ days: 7 }).toJSDate() } },
        { startAt: { $gt: endOfDay.toJSDate(), $lte: now.plus({ days: 7 }).toJSDate() } },
      ],
    })
      .sort({ startAt: 1, dueAt: 1 })
      .limit(20)
      .lean(),
  ]);

  const scored = todayTasks
    .map((t) => {
      const anchor = t.startAt || t.dueAt;
      const hoursLeft = anchor ? (anchor.getTime() - now.toMillis()) / 3.6e6 : 24;
      const urgency = URGENCY_WEIGHT[t.priority] ?? 30;
      // Fixed-time commitments cannot be moved, so they lead.
      const fixed = t.kind === 'event' ? 40 : 0;
      const pressure = hoursLeft <= 0 ? 80 : Math.max(0, 48 - hoursLeft) * 1.5;
      return { ...t, id: String(t._id), score: Math.round(urgency + fixed + pressure) };
    })
    .sort((a, b) => b.score - a.score);

  const committedMinutes = scored.reduce(
    (sum, t) => sum + (t.estimatedMinutes || (t.kind === 'event' ? 60 : 45)),
    0
  );
  const studyMinutes = user.preferences.studyWindows.reduce((sum, w) => {
    const [sh, sm] = w.start.split(':').map(Number);
    const [eh, em] = w.end.split(':').map(Number);
    return sum + Math.max(0, eh * 60 + em - (sh * 60 + sm));
  }, 0);

  return {
    date: now.toISODate(),
    greeting: greetingFor(now, user.name),
    today: scored,
    overdue: overdue.map((t) => ({ ...t, id: String(t._id) })),
    upcoming: upcoming.map((t) => ({ ...t, id: String(t._id) })),
    load: {
      committedMinutes,
      availableMinutes: studyMinutes,
      verdict:
        committedMinutes > studyMinutes * 1.2
          ? 'overloaded'
          : committedMinutes > studyMinutes * 0.6
            ? 'busy'
            : 'comfortable',
    },
  };
}

function greetingFor(now, name) {
  const first = (name || '').split(' ')[0] || 'there';
  const h = now.hour;
  if (h < 5) return `Still up, ${first}?`;
  if (h < 12) return `Good morning, ${first}.`;
  if (h < 17) return `Good afternoon, ${first}.`;
  return `Good evening, ${first}.`;
}
