/**
 * A day marker on the time rail: a short tick where the rail crosses into a
 * new day, and the day's name. Shared by every rail so the planner reads the
 * same way wherever you are in it.
 */
export default function DayMarker({ heading, tone, count, first }) {
  const rose = tone === 'overdue';
  return (
    <div className={`rail-row pb-1 ${first ? 'pt-1' : 'pt-6'}`}>
      <span />
      <span className="flex justify-center">
        <span
          className={`mt-2.5 h-px w-3 ${rose ? 'bg-ember-500/60' : 'bg-ink-600'}`}
          aria-hidden="true"
        />
      </span>
      <h3 className={`flex items-center gap-2.5 pl-3 ${rose ? 'text-ember-400' : 'text-ink-200'}`}>
        <span className="label" style={rose ? { color: 'inherit' } : undefined}>
          {heading}
        </span>
        {count > 0 && (
          <span className="tabular rounded bg-ink-850 px-1.5 text-[11px] font-bold text-ink-400">
            {count}
          </span>
        )}
      </h3>
    </div>
  );
}
