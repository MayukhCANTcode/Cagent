import { useEffect, useMemo, useState } from 'react';
import { DateTime } from 'luxon';
import { api } from '../lib/api';
import { BookIcon, SparkIcon, CheckIcon } from './Icons';

/**
 * Exam planner.
 *
 * The plan is previewed before anything is written: a revision schedule you
 * did not agree to is just clutter in your calendar.
 */
export default function StudyPlanner({ zone, onApplied, onError }) {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  const load = async () => {
    setLoading(true);
    setApplied(false);
    try {
      setPlan(await api.studyPlan(14));
    } catch (err) {
      onError?.(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byDay = useMemo(() => {
    const map = new Map();
    for (const session of plan?.sessions || []) {
      if (!map.has(session.day)) map.set(session.day, []);
      map.get(session.day).push(session);
    }
    return [...map.entries()];
  }, [plan]);

  const apply = async () => {
    setApplying(true);
    try {
      await api.applyStudyPlan(plan.sessions);
      setApplied(true);
      onApplied?.();
    } catch (err) {
      onError?.(err.message);
    } finally {
      setApplying(false);
    }
  };

  if (loading) return <div className="panel h-48 animate-pulse" />;

  return (
    <section className="panel overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-800 px-5 py-4">
        <div className="flex items-center gap-3">
          <BookIcon size={20} className="text-violet-400" />
          <div>
            <h3 className="font-display text-xl text-ink-200">Revision plan</h3>
            <p className="text-sm text-ink-400">{plan?.message}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost" onClick={load}>
            <SparkIcon size={16} /> Rebuild
          </button>
          {plan?.sessions?.length > 0 && (
            <button type="button" className="btn-primary" onClick={apply} disabled={applying || applied}>
              <CheckIcon size={16} />
              {applied ? 'Added' : applying ? 'Adding…' : 'Add to planner'}
            </button>
          )}
        </div>
      </header>

      {plan?.exams?.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-ink-800 px-5 py-3">
          {plan.exams.map((exam) => (
            <span key={exam.id} className="chip border-ember-500/40 bg-ember-500/10 text-ember-400">
              {exam.course || exam.title} ·{' '}
              {DateTime.fromISO(exam.at, { zone }).toFormat('ccc d LLL')}
            </span>
          ))}
        </div>
      )}

      {byDay.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-ink-400">
          Add your exams by voice first — then this builds a schedule around your classes and the
          free time you actually have.
        </p>
      ) : (
        <ol className="divide-y divide-ink-800">
          {byDay.map(([day, sessions]) => (
            <li key={day} className="flex gap-4 px-5 py-4">
              <div className="w-20 shrink-0">
                <p className="font-mono text-xs text-ink-400">
                  {DateTime.fromISO(day, { zone }).toFormat('ccc')}
                </p>
                <p className="font-display text-2xl text-ink-200">
                  {DateTime.fromISO(day, { zone }).toFormat('d')}
                </p>
              </div>
              <ul className="min-w-0 flex-1 space-y-2">
                {sessions.map((session, i) => (
                  <li
                    key={i}
                    className="flex items-center gap-3 rounded-lg border border-ink-800 bg-ink-900/50 px-3 py-2"
                  >
                    <span className="font-mono text-xs text-violet-400">
                      {DateTime.fromISO(session.startAt, { zone }).toFormat('HH:mm')}–
                      {DateTime.fromISO(session.endAt, { zone }).toFormat('HH:mm')}
                    </span>
                    <span className="min-w-0 truncate text-sm text-ink-200">{session.title}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
