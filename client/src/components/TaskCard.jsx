import { CheckIcon, TrashIcon } from './Icons';
import { CATEGORY_STYLE, PRIORITY_STYLE, whenLabel, isOverdue, minutesLabel } from '../lib/format';

export default function TaskCard({ task, zone, onToggle, onDelete, compact = false }) {
  const category = CATEGORY_STYLE[task.category] || CATEGORY_STYLE.other;
  const done = task.status === 'done';
  const overdue = isOverdue(task, zone);

  return (
    <li
      className={`group flex items-start gap-3 rounded-xl border px-3 py-3 transition-colors ${
        done
          ? 'border-ink-800 bg-ink-900/40 opacity-60'
          : overdue
            ? 'border-ember-500/30 bg-ember-500/[0.04] hover:border-ember-500/50'
            : 'border-ink-800 bg-ink-900/40 hover:border-ink-700'
      }`}
    >
      <button
        type="button"
        onClick={() => onToggle(task)}
        aria-label={done ? `Mark ${task.title} as not done` : `Mark ${task.title} as done`}
        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition-colors ${
          done
            ? 'border-signal-400 bg-signal-400 text-ink-950'
            : 'border-ink-600 text-transparent hover:border-signal-400 hover:text-signal-400/50'
        }`}
      >
        <CheckIcon size={13} />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <span
            className={`mt-1.5 size-1.5 shrink-0 rounded-full ${PRIORITY_STYLE[task.priority] || 'bg-ink-600'}`}
            title={`${task.priority} priority`}
          />
          <p className={`min-w-0 text-sm font-medium ${done ? 'text-ink-400 line-through' : 'text-ink-200'}`}>
            {task.title}
          </p>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-3.5">
          <span className={overdue ? 'meta text-ember-400' : 'meta'}>{whenLabel(task, zone)}</span>
          {!compact && <span className={`chip ${category.cls}`}>{category.label}</span>}
          {task.course && <span className="meta">{task.course}</span>}
          {task.estimatedMinutes > 0 && <span className="meta">{minutesLabel(task.estimatedMinutes)}</span>}
          {task.location && <span className="meta">@ {task.location}</span>}
          {task.googleEventId && <span className="meta text-sky-cool">synced</span>}
        </div>
      </div>

      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(task)}
          aria-label={`Delete ${task.title}`}
          className="shrink-0 text-ink-600 opacity-0 transition hover:text-ember-400
                     focus-visible:opacity-100 group-hover:opacity-100"
        >
          <TrashIcon size={16} />
        </button>
      )}
    </li>
  );
}
