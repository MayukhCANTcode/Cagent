import { DateTime } from 'luxon';
import TaskCard from './TaskCard';
import DayMarker from './RailMarker';
import {
  anchorOf,
  dayHeading,
  dt,
  groupByDay,
  isOverdue,
  minutesLabel,
} from '../lib/format';

const LOAD_COPY = {
  comfortable: { label: 'Comfortable', cls: 'text-mint-400', bar: 'bg-mint-400' },
  busy: { label: 'Busy', cls: 'text-flare-400', bar: 'bg-flare-400' },
  overloaded: { label: 'More than fits', cls: 'text-ember-400', bar: 'bg-ember-500' },
};

const byAnchor = (zone) => (a, b) => {
  const av = anchorOf(a);
  const bv = anchorOf(b);
  if (!av) return 1;
  if (!bv) return -1;
  return dt(av, zone) - dt(bv, zone);
};

/**
 * The day, read top to bottom.
 *
 * Everything — what slipped, what is left today, what is coming — hangs off a
 * single rail, because a student's week does not actually arrive in three
 * separate boxes. Overdue work sits above the present moment where it
 * belongs, and the amber line marks where "now" falls in the day.
 */
export default function Digest({ digest, zone, onToggle, onUpdate, onDelete }) {
  if (!digest) return <SkeletonDigest />;

  const now = DateTime.now().setZone(zone);
  const sort = byAnchor(zone);

  const overdue = [...digest.overdue].sort(sort);
  const today = [...digest.today].sort(sort);
  const upcoming = [...digest.upcoming].sort(sort);

  // The next thing that has not happened yet — the one item worth marking.
  const nextUp = today.find((t) => t.status !== 'done' && !isOverdue(t, zone)) || null;
  const nowIndex = today.filter((t) => {
    const value = anchorOf(t);
    return value && dt(value, zone) < now;
  }).length;

  const sections = [];
  if (overdue.length) {
    sections.push({ key: 'overdue', heading: 'Overdue', tone: 'overdue', items: overdue });
  }
  sections.push({ key: 'today', heading: 'Today', items: today, nowAt: nowIndex });
  for (const [day, items] of groupByDay(upcoming, zone)) {
    sections.push({ key: day, heading: dayHeading(day, zone), items: items.sort(sort) });
  }

  const nothingAtAll = !overdue.length && !today.length && !upcoming.length;

  return (
    <div className="panel p-5 sm:p-6">
      <DayHeader digest={digest} zone={zone} overdueCount={overdue.length} />

      {nothingAtAll ? (
        <p className="mt-6 rounded-lg border border-dashed border-ink-600 px-6 py-12 text-center text-[15px] text-ink-400">
          Nothing on the calendar. Say a deadline out loud and it will appear here.
        </p>
      ) : (
        <div className="rail mt-5">
          {sections.map((section, index) => (
            <section key={section.key}>
              <DayMarker
                heading={section.heading}
                tone={section.tone}
                count={section.items.length}
                first={index === 0}
              />

              {section.items.length === 0 ? (
                <p className="rail-row py-2">
                  <span />
                  <span />
                  <span className="meta pl-3">
                    {section.key === 'today' ? 'Clear for the rest of today.' : 'Nothing scheduled.'}
                  </span>
                </p>
              ) : (
                <ul>
                  {section.items.map((task, index) => (
                    <Row
                      key={task.id}
                      showNowBefore={section.nowAt === index}
                      now={now}
                      task={task}
                      zone={zone}
                      isNow={nextUp?.id === task.id}
                      onToggle={onToggle}
                      onUpdate={onUpdate}
                      onDelete={onDelete}
                    />
                  ))}
                  {section.nowAt === section.items.length && <NowLine now={now} />}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ showNowBefore, now, ...props }) {
  return (
    <>
      {showNowBefore && <NowLine now={now} />}
      <TaskCard {...props} />
    </>
  );
}

/** Where the present moment falls in today's column. */
function NowLine({ now }) {
  return (
    <li className="rail-row py-1.5" aria-hidden="true">
      <span className="tabular pr-3 text-right text-[13px] font-bold text-flare-400">
        {now.toFormat('HH:mm')}
      </span>
      <span className="flex justify-center">
        <span className="now-dot mt-[7px] size-[7px] rounded-full bg-flare-400" />
      </span>
      <span className="flex items-center gap-2.5 pl-3">
        <span className="label text-flare-400">Now</span>
        <span className="h-px w-32 bg-gradient-to-r from-flare-400/60 to-transparent sm:w-48" />
      </span>
    </li>
  );
}

function DayHeader({ digest, zone, overdueCount }) {
  const load = LOAD_COPY[digest.load.verdict] || LOAD_COPY.busy;
  const ratio = digest.load.availableMinutes
    ? Math.min(digest.load.committedMinutes / digest.load.availableMinutes, 1)
    : 0;
  const date = DateTime.fromISO(digest.date, { zone });
  const count = digest.today.length;

  // "Good afternoon, Aarav." splits so the name can carry the serif accent.
  const match = /^(.*?),\s*(.+?)\.?$/.exec(digest.greeting || '');
  const greeting = match ? `${match[1]},` : digest.greeting;
  const name = match ? match[2] : '';

  return (
    <header className="flex flex-wrap items-end justify-between gap-6 border-b border-ink-700 pb-5">
      <div>
        {/* Sans for the greeting, italic serif for the name — the accent is a
            change of voice, not just of colour. */}
        <h2 className="text-[1.875rem] leading-[1.05] tracking-[-0.03em] text-ink-200 sm:text-[2.5rem] sm:leading-[0.95]">
          {greeting}
          {name && <span className="serif-accent"> {name}</span>}
        </h2>
        <p className="mt-2.5 text-[15px] text-ink-400">
          {date.toFormat('cccc, d LLLL')}
          {count > 0 && ` — ${count} thing${count > 1 ? 's' : ''} today`}
          {overdueCount > 0 && (
            <span className="font-semibold text-ember-400">
              {count > 0 ? ', ' : ' — '}
              {overdueCount} still open from before
            </span>
          )}
        </p>
      </div>

      <div className="w-48">
        <p className="label mb-2">Workload</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-ink-800">
          <div
            className={`h-full rounded-full ${load.bar} transition-[width] duration-700`}
            style={{ width: `${Math.max(ratio * 100, 4)}%` }}
          />
        </div>
        <p className="mt-2 text-[13px] text-ink-400">
          <span className={`font-semibold ${load.cls}`}>{load.label}</span> —{' '}
          {minutesLabel(digest.load.committedMinutes) || 'nothing'} against{' '}
          {minutesLabel(digest.load.availableMinutes) || 'no'} free
        </p>
      </div>
    </header>
  );
}

function SkeletonDigest() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="h-20 animate-pulse rounded-xl bg-ink-850" />
      <div className="h-48 animate-pulse rounded-xl bg-ink-850" />
    </div>
  );
}
