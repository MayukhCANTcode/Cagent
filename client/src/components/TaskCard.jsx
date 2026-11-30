import { useState } from 'react';
import { DateTime } from 'luxon';
import { CheckIcon, TrashIcon, ClockIcon } from './Icons';
import { CATEGORY_STYLE, isOverdue, minutesLabel, anchorOf, railTime } from '../lib/format';

/**
 * One item, hung off the time rail.
 *
 * The row is a three-column grid — time, dot, body — so every item in a list
 * lines up against the same vertical line. The dot is both the state marker
 * and the completion control: the thing that shows where you are in the day
 * is the thing you click when you are past it.
 */
export default function TaskCard({
  task,
  zone,
  onToggle,
  onUpdate,
  onDelete,
  isNow = false,
  compact = false,
}) {
  const category = CATEGORY_STYLE[task.category] || CATEGORY_STYLE.other;
  const done = task.status === 'done';
  const overdue = isOverdue(task, zone);
  const urgent = task.priority === 'critical' || task.priority === 'high';

  const [editingTime, setEditingTime] = useState(false);
  const [savingTime, setSavingTime] = useState(false);

  const anchor = anchorOf(task);
  const initialLocal = anchor
    ? DateTime.fromISO(typeof anchor === 'string' ? anchor : anchor.toISOString(), { zone }).toFormat(
        "yyyy-LL-dd'T'HH:mm"
      )
    : '';
  const [draftTime, setDraftTime] = useState(initialLocal);

  const openTimeEditor = () => {
    setDraftTime(initialLocal);
    setEditingTime(true);
  };

  const saveTime = async (e) => {
    e.preventDefault();
    if (!onUpdate) return;
    setSavingTime(true);
    try {
      const when = draftTime ? DateTime.fromISO(draftTime, { zone }) : null;
      const iso = when ? when.toISO() : null;
      const isEvent = task.kind === 'event' || Boolean(task.startAt);
      const patch = isEvent
        ? {
            startAt: iso,
            endAt: when ? when.plus({ minutes: task.estimatedMinutes || 60 }).toISO() : null,
            allDay: false,
          }
        : { dueAt: iso, allDay: false };
      await onUpdate(task, patch);
      setEditingTime(false);
    } finally {
      setSavingTime(false);
    }
  };

  const timeTone = done
    ? 'text-ink-600'
    : overdue
      ? 'text-ember-400'
      : isNow
        ? 'text-flare-400'
        : 'text-ink-400';

  return (
    <li className="rail-row group relative rounded-lg py-2 transition-colors hover:bg-ink-850">
      <span className={`tabular pr-3 pt-px text-right text-[13px] leading-[1.15] ${timeTone}`}>
        {railTime(task, zone)}
      </span>

      <span className="flex justify-center pt-1">
        <StateDot
          done={done}
          overdue={overdue}
          isNow={isNow}
          title={task.title}
          onClick={() => onToggle?.(task)}
        />
      </span>

      <div className="min-w-0 pl-3">
        <div className="flex items-start gap-3">
          <p
            className={`min-w-0 flex-1 text-[15px] leading-6 ${
              done
                ? 'text-ink-400 line-through decoration-ink-600'
                : urgent
                  ? 'font-semibold text-ink-200'
                  : 'font-medium text-ink-200'
            }`}
          >
            {task.title}
          </p>

          <span className="flex shrink-0 items-center gap-1 pt-0.5">
            {onUpdate && !editingTime && (
              <button
                type="button"
                onClick={openTimeEditor}
                aria-label={`Change when ${task.title} happens`}
                title="Change date or time"
                className="rounded p-1 text-ink-600 opacity-0 transition hover:text-signal-400
                           focus-visible:opacity-100 group-hover:opacity-100"
              >
                <ClockIcon size={15} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(task)}
                aria-label={`Delete ${task.title}`}
                className="rounded p-1 text-ink-600 opacity-0 transition hover:text-ember-400
                           focus-visible:opacity-100 group-hover:opacity-100"
              >
                <TrashIcon size={15} />
              </button>
            )}
          </span>
        </div>

        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {!compact && <span className={`chip ${category.cls}`}>{category.label}</span>}
          {task.course && <span className="meta text-ink-300">{task.course}</span>}
          {task.location && <span className="meta">{task.location}</span>}
          {task.estimatedMinutes > 0 && (
            <span className="meta">{minutesLabel(task.estimatedMinutes)}</span>
          )}
          {task.googleEventId && (
            <span className="chip border-sky-cool/40 bg-sky-cool/10 text-sky-cool">
              Google Calendar
            </span>
          )}
        </div>

        {editingTime && (
          <form onSubmit={saveTime} className="mt-2 flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              className="field w-auto text-[13px]"
              value={draftTime}
              onChange={(e) => setDraftTime(e.target.value)}
              aria-label="Date and time"
              autoFocus
            />
            <button type="submit" className="btn-primary px-3 py-1 text-xs" disabled={savingTime}>
              {savingTime ? 'Saving' : 'Save'}
            </button>
            <button
              type="button"
              className="btn-quiet px-2 py-1 text-xs"
              onClick={() => setEditingTime(false)}
              disabled={savingTime}
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </li>
  );
}

/**
 * The dot on the rail. Its appearance is the item's state; clicking it
 * completes the item. The visible dot is small so the rail stays quiet, but
 * the hit area is padded out well past it.
 */
function StateDot({ done, overdue, isNow, title, onClick }) {
  const look = done
    ? 'border-mint-400 bg-mint-400 text-white'
    : overdue
      ? 'border-ember-500 bg-ember-500/25 text-ember-400'
      : isNow
        ? 'now-dot border-flare-400 bg-flare-400 text-white'
        : 'border-ink-600 bg-ink-950 text-transparent group-hover:border-ink-400';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={done ? `Mark ${title} as not done` : `Mark ${title} as done`}
      title={done ? 'Mark as not done' : 'Mark as done'}
      className={`relative grid size-[13px] place-items-center rounded-full border transition-colors
                  before:absolute before:-inset-[7px] before:content-[''] ${look}`}
    >
      <CheckIcon size={8} strokeWidth={3} className={done ? '' : 'opacity-0 group-hover:opacity-40'} />
    </button>
  );
}
