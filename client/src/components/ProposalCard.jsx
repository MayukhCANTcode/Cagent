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
    <section className="card-loud rise overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink-200 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="label mb-2">You said</p>
          <p className="truncate font-display text-[17px] italic text-ink-300">
            “{proposal.transcript}”
          </p>
          <p className="mt-2 text-[19px] font-bold leading-snug tracking-[-0.02em] text-ink-200">
            {proposal.reply}
          </p>
        </div>
        <ConfidenceDial value={confidence} />
      </header>

      {proposal.clarification && (
        <div className="flex items-start gap-3 border-b border-ink-700 bg-flare-100 px-5 py-3">
          <AlertIcon size={17} className="mt-0.5 shrink-0 text-[#9a5a12]" />
          <p className="text-sm font-medium text-[#9a5a12]">{proposal.clarification}</p>
        </div>
      )}

      {operations.length > 0 && (
        <ul className="divide-y divide-ink-700">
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
        <EmailDraftCard initialDraft={proposal.emailDraft} onToast={onToast} onDiscard={onDiscard} />
      )}

      {proposal.results && (
        <div className="px-5 py-4">
          {proposal.results.length === 0 ? (
            <p className="text-sm text-ink-400">Nothing scheduled in that window.</p>
          ) : (
            <ul className="space-y-1.5">
              {proposal.results.slice(0, 8).map((t) => (
                <li key={t.id} className="flex items-baseline gap-2.5 text-sm text-ink-300">
                  <span className="size-1 shrink-0 translate-y-[-2px] rounded-full bg-ink-600" />
                  {t.title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {operations.length > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-700 bg-ink-900 px-5 py-3">
          <p className="text-[13px] text-ink-400">
            {proposal.meta?.degraded
              ? 'Read by the offline parser'
              : `Read by ${proposal.meta?.model || 'Gemini'}`}
            {proposal.meta?.latencyMs ? ` in ${proposal.meta.latencyMs} ms` : ''}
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
              <CheckIcon size={16} /> {busy ? 'Saving' : 'Add to calendar'}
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
        {isCreate && patch.category && <span className={`chip ${category.cls}`}>{category.label}</span>}
        {patch.course && <span className="meta text-ink-300">{patch.course}</span>}
        {op.dateExpression && (
          <span className="meta">
            read from “{op.dateExpression}”
            {op.dateSource === 'resolver_override' && (
              <span className="ml-1.5 text-signal-400">date corrected</span>
            )}
          </span>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="ml-auto text-[13px] text-ink-400 transition-colors hover:text-ember-400"
        >
          Remove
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
            {op.targetTitle || patch.title || 'That item'}
          </p>
        )}

        {(isCreate || op.op === 'update') && (
          <label className="flex items-center gap-2">
            <ClockIcon size={16} className="text-ink-400" />
            <input
              type="datetime-local"
              className="field w-auto text-[13px]"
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
        <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 text-sm">
          <span className="font-medium text-signal-400">{op.whenLabel}</span>
          {patch.estimatedMinutes ? (
            <span className="meta">about {patch.estimatedMinutes} min</span>
          ) : null}
          {patch.reminders?.length ? (
            <span className="meta">
              {patch.reminders.length} reminder{patch.reminders.length > 1 ? 's' : ''}
            </span>
          ) : null}
        </p>
      )}

      {op.issues?.map((issue, i) => (
        <p
          key={i}
          className={`mt-2 flex items-start gap-2 text-[13px] ${
            issue.blocking ? 'text-ember-400' : 'text-ink-400'
          }`}
        >
          {issue.blocking && <AlertIcon size={14} className="mt-0.5 shrink-0" />}
          {issue.message}
        </p>
      ))}
    </li>
  );
}

/**
 * How sure the interpreter is. A dial rather than a number alone, because the
 * useful question is "is this safe to accept without reading it closely", and
 * a shape answers that faster than a percentage.
 */
function ConfidenceDial({ value }) {
  const tone = value >= 80 ? 'text-mint-400' : value >= 55 ? 'text-sky-cool' : 'text-ember-400';
  const circumference = 2 * Math.PI * 16;
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <svg width="40" height="40" viewBox="0 0 40 40" className={tone} aria-hidden="true">
        <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.18" />
        <circle
          cx="20"
          cy="20"
          r="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
          transform="rotate(-90 20 20)"
        />
      </svg>
      <div className="leading-tight">
        <p className={`tabular text-[15px] font-semibold ${tone}`}>{value}%</p>
        <p className="text-[12px] text-ink-400">sure</p>
      </div>
    </div>
  );
}
