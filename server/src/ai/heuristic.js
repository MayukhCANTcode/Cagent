/**
 * Rule-based fallback interpreter.
 *
 * Used when GEMINI_API_KEY is absent or the API is failing. It handles the
 * common shapes well enough that the planner stays usable offline, and it
 * emits exactly the same plan object the model does, so nothing downstream
 * needs to know which produced it.
 */

const DATE_PHRASE = new RegExp(
  [
    '\\b(?:on|by|at|before|due)?\\s*',
    '(',
    'day after tomorrow|today|tonight|tomorrow|yesterday',
    '|(?:next|this|coming|upcoming)\\s+(?:week|month|weekend|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*',
    '|(?:in|after)\\s+(?:a|an|one|two|three|four|five|six|seven|ten|\\d+)\\s+(?:day|week|month|hour)s?',
    '|(?:mon|tues?|wed|thur?s?|fri|sat|sun)[a-z]*day',
    '|end of (?:the )?month',
    '|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?',
    '|\\d{4}-\\d{2}-\\d{2}',
    '|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*',
    ')',
    '(\\s+(?:at\\s+)?\\d{1,2}(?::\\d{2})?\\s*(?:am|pm))?',
  ].join(''),
  'i'
);

const TIME_ONLY = /\b(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})\b/i;

const CATEGORY_HINTS = [
  [/\b(assignment|submission|homework|lab record|journal|write[- ]?up)\b/i, 'assignment', 'deadline'],
  [/\b(exam|internal|mid[- ]?sem|end[- ]?sem|unit test|quiz|viva|practical)\b/i, 'exam', 'event'],
  [/\b(mini project|capstone|project|review \d|demo)\b/i, 'project', 'deadline'],
  [/\b(placement|interview|aptitude|online assessment|\boa\b|hr round|technical round|resume)\b/i, 'placement', 'event'],
  [/\b(club|fest|committee|rehearsal|event)\b/i, 'club', 'event'],
  [/\b(class|lecture|lab|tutorial)\b/i, 'class', 'event'],
  [/\b(meeting|call|discussion)\b/i, 'other', 'event'],
];

const COURSE_HINTS = /\b(dbms|dsa|oops?|os|cn|coa|toc|daa|ml|ai|maths?[- ]?\d|physics|chemistry|java|python|c\+\+)\b/i;

const COMPLETE_RE = /\b(done with|finished|completed|submitted|i'?ve done|turned in|wrapped up)\b/i;
const CANCEL_RE = /\b(cancel|drop|remove|delete|call off)\b/i;
const UPDATE_RE = /\b(push|move|reschedule|postpone|shift|change)\b.*\bto\b/i;
const QUERY_RE = /\b(what|when|which|how many|show|list|do i have|priorit|due|schedule|free)\b.*\?|^\s*(what|when|which|show|list)\b/i;
const PLAN_RE = /\b(plan|prepare|revision|study schedule|organi[sz]e my study)\b/i;
const EMAIL_RE = /\b(?:draft|write|send|compose)?\s*(?:an?\s+)?e?-?mail\b/i;
const EMAIL_ADDR_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;

export function heuristicInterpret(transcript, now, openItems) {
  const text = transcript.trim();
  const lower = text.toLowerCase();

  const dateMatch = text.match(DATE_PHRASE);
  const timeMatch = text.match(TIME_ONLY);
  const dateExpression =
    [dateMatch?.[1], dateMatch?.[2]?.trim() || timeMatch?.[1]]
      .filter(Boolean)
      .join(' ')
      .trim() || null;

  const base = (op) => ({
    op,
    targetRef: null, title: null, notes: null, category: null, course: null, kind: null,
    dateExpression: null, dateTime: null, endDateTime: null, allDay: null, location: null,
    priority: null, estimatedMinutes: null, reminderLeadMinutes: null, newStatus: null,
  });

  if (PLAN_RE.test(lower) && /\b(exam|test|revision|study)\b/i.test(lower)) {
    return {
      intent: 'plan_study',
      confidence: 0.6,
      reply: 'Building a revision plan around your exams.',
      clarification: null,
      operations: [{ ...base('plan_study'), dateExpression }],
      query: null,
    };
  }

  if (EMAIL_RE.test(lower)) {
    const addr = text.match(EMAIL_ADDR_RE)?.[0] || '';
    const cleaned = text
      .replace(EMAIL_ADDR_RE, '')
      .replace(/\b(?:draft|write|send|compose)?\s*(?:an?\s+)?e?-?mail\s*(?:to)?\b/i, '')
      .replace(/^\s*(?:saying|about|that)\s+/i, '')
      .trim();
    return {
      intent: 'email_draft',
      confidence: 0.72,
      reply: 'Drafted an email for you to review.',
      clarification: null,
      operations: [],
      query: null,
      emailDraft: {
        to: addr || null,
        subject: cleaned ? cleaned.slice(0, 60) : 'Quick note',
        body: cleaned || text,
      },
    };
  }

  if (COMPLETE_RE.test(lower) || CANCEL_RE.test(lower)) {
    const completing = COMPLETE_RE.test(lower);
    const ref = bestMatch(lower, openItems);
    return {
      intent: completing ? 'complete' : 'cancel',
      confidence: ref ? 0.6 : 0.3,
      reply: ref
        ? `${completing ? 'Marked' : 'Cancelled'} ${ref.item.title}.`
        : 'Which one do you mean?',
      clarification: ref ? null : 'Which item should I update?',
      operations: ref
        ? [{ ...base(completing ? 'complete' : 'cancel'), targetRef: ref.index + 1 }]
        : [],
      query: null,
    };
  }

  if (UPDATE_RE.test(lower) && dateExpression) {
    const ref = bestMatch(lower, openItems);
    return {
      intent: 'update',
      confidence: ref ? 0.55 : 0.3,
      reply: ref ? `Moving ${ref.item.title}.` : 'Which one should I move?',
      clarification: ref ? null : 'Which item should I reschedule?',
      operations: ref ? [{ ...base('update'), targetRef: ref.index + 1, dateExpression }] : [],
      query: null,
    };
  }

  if (QUERY_RE.test(lower)) {
    const scope = /\btomorrow\b/.test(lower)
      ? 'tomorrow'
      : /\bnext week\b/.test(lower)
        ? 'next_week'
        : /\bweek\b/.test(lower)
          ? 'this_week'
          : /\boverdue|missed|late\b/.test(lower)
            ? 'overdue'
            : 'today';
    return {
      intent: 'query',
      confidence: 0.7,
      reply: "Here's what you have.",
      clarification: null,
      operations: [],
      query: { scope, from: null, to: null, category: null, course: null },
    };
  }

  // Default: treat it as something to add.
  let category = 'other';
  let kind = dateExpression ? 'deadline' : 'todo';
  for (const [re, cat, k] of CATEGORY_HINTS) {
    if (re.test(lower)) {
      category = cat;
      kind = k;
      break;
    }
  }

  const title = buildTitle(text, dateMatch, timeMatch);
  if (!title) {
    return {
      intent: 'unclear',
      confidence: 0.2,
      reply: 'I did not catch that.',
      clarification: 'What would you like me to add?',
      operations: [],
      query: null,
    };
  }

  const course = text.match(COURSE_HINTS)?.[1]?.toUpperCase() || null;

  return {
    intent: 'create',
    confidence: dateExpression ? 0.82 : 0.45,
    reply: `Added: ${title}.`,
    clarification: null,
    operations: [
      {
        ...base('create'),
        title,
        category,
        course,
        kind,
        dateExpression,
        priority: ['exam', 'placement'].includes(category) ? 'critical' : 'medium',
        estimatedMinutes: kind === 'event' ? 60 : 90,
      },
    ],
    query: null,
  };
}

function buildTitle(text, dateMatch, timeMatch) {
  let t = text;
  if (dateMatch) t = t.replace(dateMatch[0], ' ');
  if (timeMatch) t = t.replace(timeMatch[0], ' ');
  t = t
    .replace(/\b(no time|all day|skip)\b/gi, ' ')
    .replace(/^\s*(hey|ok|okay|please|pls|buddy|campus ?buddy)[,\s]+/i, '')
    .replace(/\b(remind me to|remind me|i have|i've got|i got|there is|there's|add|create|schedule|set up)\b/gi, ' ')
    .replace(/^\s*(my|the)\s+/i, '')
    // Dictation leaves dangling copulas once the date phrase is cut out:
    // "my python assignment is due <friday>" → "python assignment".
    .replace(/\s+\b(is|are|will be|gets|has)\b(\s+(due|scheduled|happening))?\s*$/i, '')
    .replace(/\s+\b(due|at|on|by|for)\b\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '');
  if (t.length < 3) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function bestMatch(lower, openItems) {
  const words = new Set(lower.split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  let best = null;
  openItems.forEach((item, index) => {
    const itemWords = `${item.title} ${item.course}`.toLowerCase().split(/[^a-z0-9]+/);
    const score = itemWords.filter((w) => w.length > 2 && words.has(w)).length;
    if (score > 0 && (!best || score > best.score)) best = { item, index, score };
  });
  return best;
}
