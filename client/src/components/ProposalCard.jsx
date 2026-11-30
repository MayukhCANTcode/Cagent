import { useState } from 'react';
import { DateTime } from 'luxon';
import { CheckIcon, XIcon, AlertIcon, ClockIcon } from './Icons';
import { CATEGORY_STYLE } from '../lib/format';
import EmailDraftCard from './EmailDraftCard';

const OP_LABEL = {
  create: 'Add',
  complete: 'Mark done',
  update: 'Reschedule',
  cancel: 'Cancel',
  plan_study: 'Build study plan',
};

/**
 * The confirmation surface.
 *
 * Everything the interpreter inferred is shown and editable before it is
 * written — including how it read the date, and from which words. A student
 * should be able to see "this Friday → Fri 5 Dec" and catch a mistake in a
 * glance rather than discover it the morning after a deadline.
 */
export default function ProposalCard({ proposal, zone, onConfirm, onDiscard, onToast, busy }) {
  const [operations, setOperations] = useState(proposal.operations || []);

  const patchOperation = (index, patch) =>
    setOperations((ops) =>
      ops.map((op, i) => {
        if (i !== index) return op;
        const nextIssues =
          patch.allDay === false && op.issues
            ? op.issues.filter((issue) => issue.code !== 'missing_time')
            : op.issues;
        return { ...op, issues: nextIssues, patch: { ...op.patch, ...patch }, edited: true };
      })
    );

  const dropOperation = (index) => setOperations((ops) => ops.filter((_, i) => i !== index));

  const blocking = operations.some((op) => op.issues?.some((i) => i.blocking));
  const confidence = Math.round((proposal.confidence || 0) * 100);

  return (
    <section className="panel rise overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0">
          <p className="meta mb-1">Heard</p>
          <p className="truncate text-sm text-ink-300">“{proposal.transcript}”</p>
          <p className="mt-2 font-display text-xl text-ink-200">{proposal.reply}</p>
        </div>
        <ConfidenceDial value={confidence} />
      </header>

      {proposal.clarification && (
        <div className="flex items-start gap-3 border-b border-ink-800 bg-ember-500/5 px-5 py-3">
          <AlertIcon size={18} className="mt-0.5 shrink-0 text-ember-400" />
          <p className="text-sm text-ember-400">{proposal.clarification}</p>
        </div>
      )}

      {operations.length > 0 && (
        <ul className="divide-y divide-ink-800">
          {operations.map((op, index) => (
            <OperationRow
              key={index}
              op={op}
              zone={zone}
              onChange={(patch) => patchOperation(index, patch)}
              onRemove={() => dropOperation(index)}
            />
          ))}
        </ul>
      )}

      {proposal.intent === 'email_draft' && proposal.emailDraft && (
        <EmailDraftCard
          initialDraft={proposal.emailDraft}
          onToast={onToast}
          onDiscard={onDiscard}
        />
      )}

      {proposal.results && (
        <div className="px-5 py-4">
          <p className="meta mb-2">{proposal.results.length} item(s)</p>
          <ul className="space-y-1 text-sm text-ink-300">
            {proposal.results.slice(0, 8).map((t) => (
              <li key={t.id}>· {t.title}</li>
            ))}
            {proposal.results.length === 0 && <li className="text-ink-400">Nothing scheduled.</li>}
          </ul>
        </div>
      )}

      {operations.length > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-800 px-5 py-3">
          <p className="meta">
            {proposal.meta?.degraded ? 'Rule-based reading' : `Read by ${proposal.meta?.model || 'Gemini'}`}
            {proposal.meta?.latencyMs ? ` · ${proposal.meta.latencyMs}ms` : ''}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-quiet" onClick={onDiscard} disabled={busy}>
              <XIcon size={16} /> Discard
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onConfirm(operations)}
              disabled={busy || blocking}
              title={blocking ? 'Fix the highlighted details first' : undefined}
            >
              <CheckIcon size={16} /> {busy ? 'Saving…' : 'Confirm & Add to Calendar'}
            </button>
          </div>
        </footer>
      )}
    </section>
  );
}

function OperationRow({ op, zone, onChange, onRemove }) {
  const patch = op.patch || {};
  const isCreate = op.op === 'create';
  const dateField = patch.startAt ? 'startAt' : 'dueAt';
  const dateValue = patch[dateField];
  const category = CATEGORY_STYLE[patch.category] || CATEGORY_STYLE.other;

  const localValue = dateValue
    ? DateTime.fromISO(dateValue, { zone }).toFormat("yyyy-LL-dd'T'HH:mm")
    : '';

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip border-ink-600 bg-ink-800 text-ink-300">{OP_LABEL[op.op] || op.op}</span>
        {isCreate && patch.category && (
          <span className={`chip ${category.cls}`}>{category.label}</span>
        )}
        {patch.course && <span className="meta">{patch.course}</span>}
        {op.dateExpression && (
          <span className="meta text-ink-400">
            from “{op.dateExpression}”
            {op.dateSource === 'resolver_override' && (
              <span className="ml-1 text-signal-400">· date corrected</span>
            )}
          </span>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="ml-auto text-xs text-ink-400 hover:text-ember-400"
        >
          remove
        </button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
        {isCreate ? (
          <input
            className="field font-medium"
            value={patch.title || ''}
            onChange={(e) => onChange({ title: e.target.value })}
            aria-label="Title"
          />
        ) : (
          <p className="self-center text-sm font-medium text-ink-200">
            {op.targetTitle || patch.title || '—'}
          </p>
        )}

        {(isCreate || op.op === 'update') && (
          <label className="flex items-center gap-2">
            <ClockIcon size={16} className="text-ink-400" />
            <input
              type="datetime-local"
              className="field w-auto font-mono text-xs"
              value={localValue}
              onChange={(e) => {
                const dt = e.target.value ? DateTime.fromISO(e.target.value, { zone }) : null;
                const iso = dt ? dt.toISO() : null;
                const update = { [dateField]: iso, allDay: false };
                if (dateField === 'startAt' && dt) {
                  update.endAt = dt.plus({ minutes: patch.estimatedMinutes || 60 }).toISO();
                }
                onChange(update);
              }}
              aria-label="When"
            />
          </label>
        )}
      </div>

      {op.whenLabel && (
        <p className="mt-2 text-sm text-ink-300">
          <span className="text-signal-400">{op.whenLabel}</span>
          {patch.estimatedMinutes ? ` · about ${patch.estimatedMinutes} min` : ''}
          {patch.reminders?.length ? ` · ${patch.reminders.length} reminder(s)` : ''}
        </p>
      )}

      {op.issues?.map((issue, i) => (
        <p
          key={i}
          className={`mt-2 text-xs ${issue.blocking ? 'text-ember-400' : 'text-ink-400'}`}
        >
          {issue.blocking ? '⚠ ' : '· '}
          {issue.message}
        </p>
      ))}
    </li>
  );
}

function ConfidenceDial({ value }) {
  const tone = value >= 80 ? 'text-signal-400' : value >= 55 ? 'text-sky-cool' : 'text-ember-400';
  const circumference = 2 * Math.PI * 16;
  return (
    <div className="flex shrink-0 items-center gap-2">
      <svg width="42" height="42" viewBox="0 0 40 40" className={tone} aria-hidden="true">
        <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.15" />
        <circle
          cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
          transform="rotate(-90 20 20)"
        />
      </svg>
      <div>
        <p className={`font-mono text-sm ${tone}`}>{value}%</p>
        <p className="meta">confidence</p>
      </div>
    </div>
  );
}
