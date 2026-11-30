import TaskCard from './TaskCard';
import { AlertIcon } from './Icons';
import { minutesLabel } from '../lib/format';

const LOAD_COPY = {
  comfortable: { label: 'Comfortable', cls: 'text-signal-400', bar: 'bg-signal-400' },
  busy: { label: 'Busy', cls: 'text-sky-cool', bar: 'bg-sky-cool' },
  overloaded: { label: 'Overloaded', cls: 'text-ember-400', bar: 'bg-ember-500' },
};

/** Today's brief: what is on fire, what is today, what is coming. */
export default function Digest({ digest, zone, onToggle, onUpdate, onDelete }) {
  if (!digest) return <SkeletonDigest />;

  const load = LOAD_COPY[digest.load.verdict] || LOAD_COPY.busy;
  const ratio = digest.load.availableMinutes
    ? Math.min(digest.load.committedMinutes / digest.load.availableMinutes, 1.6)
    : 0;

  return (
    <div className="space-y-5">
      <header className="panel p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="meta mb-1">{digest.date}</p>
            <h2 className="font-display text-3xl text-ink-200">{digest.greeting}</h2>
            <p className="mt-1 text-sm text-ink-400">
              {digest.today.length
                ? `${digest.today.length} thing${digest.today.length > 1 ? 's' : ''} on today`
                : 'Nothing scheduled today.'}
              {digest.overdue.length > 0 && ` · ${digest.overdue.length} overdue`}
            </p>
          </div>
          <div className="min-w-[11rem]">
            <div className="mb-1 flex items-baseline justify-between">
              <span className="meta">Workload</span>
              <span className={`font-mono text-xs ${load.cls}`}>{load.label}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-ink-800">
              <div
                className={`h-full rounded-full ${load.bar} transition-all duration-500`}
                style={{ width: `${Math.min(ratio * 100, 100)}%` }}
              />
            </div>
            <p className="meta mt-1">
              {minutesLabel(digest.load.committedMinutes) || '0m'} of{' '}
              {minutesLabel(digest.load.availableMinutes) || '0m'} free time
            </p>
          </div>
        </div>
      </header>

      {digest.overdue.length > 0 && (
        <section className="panel border-ember-500/30 p-5">
          <div className="mb-3 flex items-center gap-2">
            <AlertIcon size={16} className="text-ember-400" />
            <h3 className="text-sm font-semibold text-ember-400">Overdue</h3>
          </div>
          <ul className="space-y-2">
            {digest.overdue.map((task) => (
              <TaskCard key={task.id} task={task} zone={zone} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
            ))}
          </ul>
        </section>
      )}

      <Section title="Today" count={digest.today.length}>
        {digest.today.length ? (
          <ul className="space-y-2">
            {digest.today.map((task) => (
              <TaskCard key={task.id} task={task} zone={zone} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
            ))}
          </ul>
        ) : (
          <Empty>A clear day. Say something to fill it, or enjoy it.</Empty>
        )}
      </Section>

      <Section title="Next seven days" count={digest.upcoming.length}>
        {digest.upcoming.length ? (
          <ul className="space-y-2">
            {digest.upcoming.map((task) => (
              <TaskCard key={task.id} task={task} zone={zone} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
            ))}
          </ul>
        ) : (
          <Empty>Nothing in the next week.</Empty>
        )}
      </Section>
    </div>
  );
}

function Section({ title, count, children }) {
  return (
    <section className="panel p-5">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-ink-200">{title}</h3>
        <span className="meta">{count}</span>
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }) => (
  <p className="rounded-xl border border-dashed border-ink-800 px-4 py-6 text-center text-sm text-ink-400">
    {children}
  </p>
);

function SkeletonDigest() {
  return (
    <div className="space-y-5">
      {[0, 1].map((i) => (
        <div key={i} className="panel h-36 animate-pulse p-5" />
      ))}
    </div>
  );
}
