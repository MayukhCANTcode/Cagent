import { DateTime } from 'luxon';
import { generateJson } from './gemini.js';
import { PLAN_RESPONSE_SCHEMA, planSchema } from './schema.js';
import { SYSTEM_INSTRUCTION, buildFewShotTurns, buildContextBlock } from './prompt.js';
import {
  buildTemporalContext,
  nowIn,
  parseModelDateTime,
  resolveExpression,
} from './temporal.js';
import { heuristicInterpret } from './heuristic.js';
import { config } from '../config.js';
import { Task } from '../models/Task.js';
import { Interaction } from '../models/Interaction.js';

const CONFIRM_THRESHOLD = 0.55;

/**
 * Turn one utterance into a reviewable plan.
 *
 * Nothing here writes to the planner. The result is a *proposal*: resolved,
 * validated and priced out, but still the student's to confirm. Voice input is
 * lossy enough that silently committing a misheard deadline is worse than one
 * extra tap.
 */
export async function interpretUtterance({ user, transcript, channel = 'voice', conversation = [] }) {
  const startedAt = Date.now();
  const now = nowIn(user.timezone);

  const openTasks = await Task.find({
    user: user._id,
    status: { $in: ['pending', 'in_progress'] },
  })
    .sort({ dueAt: 1, startAt: 1, createdAt: -1 })
    .limit(40)
    .lean();

  const openItems = openTasks.map((t) => ({
    id: String(t._id),
    title: t.title,
    course: t.course,
    category: t.category,
    status: t.status,
    whenLabel: describeWhen(t, now),
    raw: t,
  }));

  const recentTurns = await Interaction.find({ user: user._id, status: { $ne: 'failed' } })
    .sort({ createdAt: -1 })
    .limit(3)
    .lean();

  const context = buildContextBlock({
    temporalContext: buildTemporalContext(now),
    openItems,
    recentTurns: recentTurns.reverse().map((t) => ({ transcript: t.transcript, reply: t.reply })),
    activeConversation: conversation,
    profile: user,
  });

  const heuristicInput = conversation.length
    ? [...conversation.filter((m) => m.role === 'user').map((m) => m.text), transcript].join('. ')
    : transcript;

  let plan;
  let modelUsed = null;
  let usage = null;
  let degraded = false;

  if (config.gemini.enabled) {
    try {
      const result = await generateJson({
        systemInstruction: SYSTEM_INSTRUCTION,
        contents: [
          ...buildFewShotTurns(),
          { role: 'user', parts: [{ text: `${context}\n\nUTTERANCE\n${transcript}` }] },
        ],
        schema: PLAN_RESPONSE_SCHEMA,
      });
      plan = planSchema.parse(result.data);
      modelUsed = result.model;
      usage = result.usage;
    } catch (err) {
      // A degraded answer beats an error page: fall back to the rule-based
      // reader, and say so in the response so the UI can show it.
      console.error('[ai] gemini failed, falling back to heuristics:', err.message);
      plan = heuristicInterpret(heuristicInput, now, openItems);
      degraded = true;
    }
  } else {
    plan = heuristicInterpret(heuristicInput, now, openItems);
    degraded = true;
  }

  let operations = plan.operations
    .map((op) => resolveOperation(op, { now, openItems, user }))
    .filter(Boolean);

  const skipTimeAnswer =
    conversation.length > 0 &&
    /\b(all day|no (?:due )?time|without(?: the| a)? time|skip(?: the time)?|any ?time|doesn'?t matter|does not matter|don'?t know|idk|not sure|no idea|end of day|eod|default(?: time)?|just add(?: it)?|add it(?: anyway)?|save it|go ahead|confirm|yes|yep|yeah|do it|leave(?: the)? time|forget(?: the)? time|never ?mind(?: the)? time)\b/i.test(
      transcript
    );

  // If the student said "just add it" / "add it without the time" and the model
  // returned no operations for this turn, recover the operation from earlier turns.
  if (skipTimeAnswer && operations.length === 0) {
    const recovered = heuristicInterpret(heuristicInput, now, openItems);
    operations = recovered.operations
      .map((op) => resolveOperation(op, { now, openItems, user }))
      .filter(Boolean);
    if (operations.length > 0 && plan.intent === 'unclear') {
      plan.intent = recovered.intent;
      plan.confidence = Math.max(plan.confidence, 0.85);
    }
  }

  // A model can claim an intent its operations do not support. Trust the
  // operations — they are what would actually be written.
  let { intent, confidence } = plan;
  if (['create', 'complete', 'update', 'cancel'].includes(intent) && operations.length === 0) {
    intent = plan.clarification ? 'unclear' : intent;
    confidence = Math.min(confidence, 0.4);
  }

  const blockers = operations.flatMap((op) => op.issues.filter((i) => i.blocking));
  const missingTimeOp = skipTimeAnswer
    ? null
    : operations.find((op) => op.issues.some((i) => i.code === 'missing_time'));
  const missingDateOp = operations.find(
    (op) => op.op === 'create' && op.kind !== 'todo' && !op.patch?.dueAt && !op.patch?.startAt
  );
  const needsClarification =
    Boolean(plan.clarification && !skipTimeAnswer) ||
    blockers.length > 0 ||
    Boolean(missingTimeOp) ||
    Boolean(missingDateOp) ||
    (confidence < CONFIRM_THRESHOLD && !skipTimeAnswer);

  const missingTimePrompt = missingTimeOp
    ? missingTimeOp.kind === 'deadline'
      ? `What time is "${missingTimeOp.patch?.title || 'it'}" due?`
      : `What time is "${missingTimeOp.patch?.title || 'it'}"?`
    : null;

  const fallbackPrompt =
    blockers[0]?.message ||
    (missingDateOp ? `When is "${missingDateOp.patch?.title || 'that'}"?` : null) ||
    missingTimePrompt ||
    'Could you say that once more with the details?';

  return {
    transcript,
    channel,
    intent,
    confidence: Number(confidence.toFixed(2)),
    reply: plan.reply?.trim() || defaultReply(intent, operations),
    clarification: needsClarification ? plan.clarification || fallbackPrompt : null,
    needsClarification,
    operations,
    query: plan.query || null,
    emailDraft: plan.emailDraft || null,
    meta: {
      model: modelUsed,
      degraded,
      latencyMs: Date.now() - startedAt,
      usage,
      openItemCount: openItems.length,
    },
  };
}

/**
 * Reconcile, validate and fill in one operation.
 * Returns the operation annotated with what it will actually do, plus any
 * issues worth showing the student.
 */
function resolveOperation(op, { now, openItems, user }) {
  const issues = [];

  // --- Resolve which existing item this is about -------------------------
  let target = null;
  if (op.op !== 'create' && op.op !== 'plan_study') {
    target = resolveTarget(op, openItems);
    if (!target) {
      issues.push({
        code: 'target_not_found',
        blocking: true,
        message: `I couldn't find "${op.title || 'that item'}" in your planner. Which one did you mean?`,
      });
    }
  }

  // --- Reconcile the date ------------------------------------------------
  const kind = op.kind || (op.op === 'create' ? 'todo' : target?.raw.kind) || 'todo';
  const defaultTime = kind === 'deadline' ? { hour: 23, minute: 59 } : null;
  const deterministic = resolveExpression(op.dateExpression, now, { defaultTime });
  const fromModel = parseModelDateTime(op.dateTime, now);

  let when = null;
  let dateSource = 'none';

  if (deterministic && fromModel) {
    const sameDay = deterministic.dateTime.hasSame(fromModel, 'day');
    if (sameDay) {
      // Agreement on the day. The model usually has the better time-of-day
      // reading because it saw the whole sentence.
      when = fromModel;
      dateSource = 'agreed';
    } else if (deterministic.confidence >= 0.85) {
      when = deterministic.dateTime;
      dateSource = 'resolver_override';
      issues.push({
        code: 'date_corrected',
        blocking: false,
        message: `Read "${op.dateExpression}" as ${deterministic.dateTime.toFormat('ccc d LLL')}.`,
      });
    } else {
      when = fromModel;
      dateSource = 'model';
    }
  } else if (deterministic) {
    when = deterministic.dateTime;
    dateSource = 'resolver';
  } else if (fromModel) {
    when = fromModel;
    dateSource = 'model';
  }

  // A deadline or event without an explicit time asks the student for a time
  // so reminders fire accurately (while keeping a fallback if skipped).
  const explicitTime = deterministic
    ? deterministic.hasExplicitTime
    : hasTimeComponent(op.dateTime);
  const missingTime = Boolean(when && (kind === 'event' || kind === 'deadline') && !explicitTime);
  if (missingTime) {
    issues.push({
      code: 'missing_time',
      blocking: false,
      message:
        kind === 'deadline'
          ? 'No due time specified — tell me a time for accurate reminders, or skip to use 11:59 pm.'
          : 'No time specified — pick a time, or skip to add it as an all-day item.',
    });
  }

  if (when && when < now.minus({ hours: 2 }) && op.op === 'create') {
    issues.push({
      code: 'in_the_past',
      blocking: false,
      message: `That lands in the past (${when.toFormat('ccc d LLL, HH:mm')}). Added anyway.`,
    });
  }

  // --- Shape the write ---------------------------------------------------
  const base = {
    op: op.op,
    targetId: target?.id || null,
    targetTitle: target?.title || null,
    issues,
    dateSource,
    dateExpression: op.dateExpression || null,
  };

  if (op.op === 'plan_study') {
    return { ...base, horizonEnd: when ? when.toISO() : null };
  }

  if (op.op === 'complete') {
    return { ...base, patch: { status: 'done', completedAt: now.toJSDate() } };
  }

  if (op.op === 'cancel') {
    return { ...base, patch: { status: 'cancelled' } };
  }

  const patch = {};
  if (op.title) patch.title = cleanTitle(op.title);
  if (op.notes) patch.notes = op.notes;
  if (op.category) patch.category = op.category;
  if (op.course) patch.course = op.course;
  if (op.location) patch.location = op.location;
  if (op.priority) patch.priority = op.priority;
  if (op.estimatedMinutes) patch.estimatedMinutes = op.estimatedMinutes;
  if (op.newStatus) patch.status = op.newStatus;
  if (op.kind) patch.kind = op.kind;

  if (when) {
    const jsDate = when.toJSDate();
    if (kind === 'deadline') {
      patch.dueAt = jsDate;
    } else if (kind === 'event') {
      patch.startAt = jsDate;
      const end = parseModelDateTime(op.endDateTime, now);
      patch.endAt =
        end && end > when
          ? end.toJSDate()
          : when.plus({ minutes: op.estimatedMinutes || 60 }).toJSDate();
    } else {
      patch.dueAt = jsDate;
    }
    patch.allDay =
      kind === 'event' &&
      (Boolean(op.allDay) || missingTime) &&
      !deterministic?.hasExplicitTime;
  }

  if (op.op === 'create') {
    patch.kind = kind;
    if (!patch.title) {
      issues.push({ code: 'no_title', blocking: true, message: 'What should I call that?' });
    }
    patch.priority = patch.priority || inferPriority(patch, now);
    patch.reminders = buildReminders({
      anchor: when,
      leads: op.reminderLeadMinutes,
      kind,
      priority: patch.priority,
      defaultLead: user.preferences.defaultReminderLeadMinutes,
      now,
    });
  }

  return { ...base, kind, patch, whenLabel: when ? formatWhen(when, kind, now, patch.allDay) : null };
}

/** Does the model's ISO string actually carry a clock time? */
function hasTimeComponent(iso) {
  return typeof iso === 'string' && /T\d{2}:\d{2}/.test(iso) && !/T00:00(:00)?$/.test(iso);
}

/**
 * Resolve targetRef to a real task. The model's number is trusted first; when
 * it is missing or out of range, fall back to scoring titles so a usable
 * reference is not lost to an off-by-one.
 */
function resolveTarget(op, openItems) {
  const ref = Number(op.targetRef);
  if (Number.isInteger(ref) && ref >= 1 && ref <= openItems.length) {
    return openItems[ref - 1];
  }
  const needle = [op.title, op.course].filter(Boolean).join(' ').toLowerCase();
  if (!needle) return null;

  const scored = openItems
    .map((item) => ({ item, score: similarity(needle, `${item.title} ${item.course}`.toLowerCase()) }))
    .sort((a, b) => b.score - a.score);

  const [best, second] = scored;
  if (!best || best.score < 0.34) return null;
  // Two equally good matches is exactly the case where guessing is wrong.
  if (second && best.score - second.score < 0.08) return null;
  return best.item;
}

/** Token-overlap similarity, weighted towards rarer (longer) tokens. */
function similarity(a, b) {
  const tokens = (s) => new Set(s.split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const t of A) {
    if (B.has(t)) shared += Math.min(t.length, 8) / 8;
    else if ([...B].some((u) => u.startsWith(t) || t.startsWith(u))) shared += 0.4;
  }
  return shared / Math.max(A.size, B.size);
}

function cleanTitle(title) {
  return title
    .replace(/\s+/g, ' ')
    .replace(/^(please|pls|hey|ok|okay)\s+/i, '')
    .trim()
    .replace(/^[a-z]/, (c) => c.toUpperCase())
    .slice(0, 160);
}

function inferPriority(patch, now) {
  const anchor = patch.startAt || patch.dueAt;
  if (['exam', 'placement'].includes(patch.category)) return 'critical';
  if (!anchor) return 'medium';
  const hours = (anchor.getTime() - now.toMillis()) / 3.6e6;
  if (hours < 48 && ['assignment', 'project'].includes(patch.category)) return 'critical';
  if (hours < 168) return 'high';
  return 'medium';
}

/**
 * Reminder ladder. The model may suggest leads; what survives is whatever is
 * still in the future, deduplicated, capped at three so notifications stay
 * meaningful.
 */
function buildReminders({ anchor, leads, kind, priority, defaultLead, now }) {
  if (!anchor) return [];
  const fallback =
    priority === 'critical'
      ? [2880, 720, 60]
      : kind === 'deadline'
        ? [1440, 180]
        : [defaultLead || 60];

  const minutes = [...new Set((leads?.length ? leads : fallback).map(Number))]
    .filter((m) => Number.isFinite(m) && m >= 0)
    .sort((a, b) => b - a)
    .slice(0, 3);

  return minutes
    .map((m) => ({ at: anchor.minus({ minutes: m }).toJSDate(), label: humanLead(m), sent: false }))
    .filter((r) => r.at.getTime() > now.toMillis());
}

function humanLead(minutes) {
  if (minutes >= 1440) return `${Math.round(minutes / 1440)} day(s) before`;
  if (minutes >= 60) return `${Math.round(minutes / 60)} hour(s) before`;
  return `${minutes} minutes before`;
}

function formatWhen(dt, kind, now, allDay = false) {
  const dayLabel = dt.hasSame(now, 'day')
    ? 'today'
    : dt.hasSame(now.plus({ days: 1 }), 'day')
      ? 'tomorrow'
      : dt.toFormat('ccc d LLL');
  const isEod = dt.hour === 23 && dt.minute === 59;
  if (kind === 'deadline') return isEod ? `due ${dayLabel}` : `due ${dayLabel} ${dt.toFormat('h:mm a')}`;
  if (allDay) return `${dayLabel} · all day`;
  return `${dayLabel} ${dt.toFormat('h:mm a')}`;
}

function describeWhen(task, now) {
  const anchor = task.startAt || task.dueAt;
  if (!anchor) return 'no date';
  const when = DateTime.fromJSDate(anchor, { zone: now.zoneName });
  const days = Math.round(when.startOf('day').diff(now.startOf('day'), 'days').days);
  const rel =
    days === 0 ? 'today' : days === 1 ? 'tomorrow' : days < 0 ? `${-days}d overdue` : `in ${days}d`;
  return `${when.toFormat('ccc d LLL HH:mm')} (${rel})`;
}

function defaultReply(intent, operations) {
  if (intent === 'query') return "Here's what you have.";
  if (operations.length) return `${operations.length} change(s) ready to confirm.`;
  return 'I did not catch anything to schedule in that.';
}
