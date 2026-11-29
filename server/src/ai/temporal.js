import { DateTime } from 'luxon';

/**
 * Deterministic temporal grounding.
 *
 * Language models are fluent but unreliable calendar arithmetic engines: ask
 * one for "next Wednesday" and it will confidently return a date that is off
 * by seven days a meaningful fraction of the time. So dates are handled in
 * three layers:
 *
 *   1. The prompt receives an explicit, pre-computed calendar (below) so the
 *      model never has to count days itself.
 *   2. The model must echo back the exact phrase it read the date from
 *      (`dateExpression`).
 *   3. That phrase is re-resolved here in plain code. Where this resolver is
 *      confident, its answer wins over the model's.
 *
 * The model is used for what it is good at — understanding messy speech — and
 * arithmetic is left to arithmetic.
 */

const WEEKDAYS = {
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3, weds: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
  sunday: 7, sun: 7,
};

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fortnight: 14,
};

/** Named times of day, in local 24h. Longest names first so "early morning" wins over "morning". */
const DAY_PARTS = [
  ['early morning', 6, 0],
  ['end of day', 23, 59],
  ['midnight', 23, 59],
  ['afternoon', 14, 0],
  ['midday', 12, 0],
  ['morning', 9, 0],
  ['evening', 18, 0],
  ['tonight', 20, 0],
  ['night', 20, 0],
  ['noon', 12, 0],
  ['eod', 23, 59],
];

const WEEKDAY_NAMES = Object.keys(WEEKDAYS).join('|');
const MONTH_NAMES = Object.keys(MONTHS).join('|');

export function nowIn(timezone) {
  return DateTime.now().setZone(timezone || 'Asia/Kolkata');
}

/**
 * Next occurrence of a weekday. `includeToday` decides whether "Friday" spoken
 * on a Friday means today or a week out — for deadlines, today still counts.
 */
export function nextWeekday(from, weekday, includeToday = true) {
  const diff = (weekday - from.weekday + 7) % 7;
  const days = diff === 0 ? (includeToday ? 0 : 7) : diff;
  return from.plus({ days }).startOf('day');
}

/**
 * A compact dated calendar injected into the prompt. Every relative phrase the
 * model is likely to meet already has its answer written out here, so the
 * model reads a date rather than computing one.
 */
export function buildTemporalContext(now) {
  const f = (dt) => dt.toFormat('cccc, d LLLL yyyy');
  const iso = (dt) => dt.toISODate();

  const lines = [
    `Right now: ${now.toFormat("cccc, d LLLL yyyy 'at' HH:mm")} (${now.zoneName}).`,
    `today = ${iso(now)} (${f(now)})`,
    `tomorrow = ${iso(now.plus({ days: 1 }))} (${f(now.plus({ days: 1 }))})`,
    `day after tomorrow = ${iso(now.plus({ days: 2 }))}`,
    'Weekday resolution:',
  ];

  for (const name of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
    const next = nextWeekday(now, WEEKDAYS[name], false);
    lines.push(
      `  this/coming ${name} = ${iso(next)}   |   next ${name} = ${iso(next.plus({ weeks: 1 }))}`
    );
  }

  const weekStart = now.startOf('week');
  lines.push(
    `this week = ${iso(weekStart)} .. ${iso(weekStart.plus({ days: 6 }))}`,
    `next week = ${iso(weekStart.plus({ weeks: 1 }))} .. ${iso(weekStart.plus({ weeks: 1, days: 6 }))}`,
    `this weekend = ${iso(nextWeekday(now, 6, true))} and ${iso(nextWeekday(now, 7, true))}`,
    `end of this month = ${iso(now.endOf('month'))}`
  );
  return lines.join('\n');
}

/**
 * Ordered rules, each returning { date, confidence } or null.
 * First match wins, so the specific patterns are listed before the loose ones.
 */
const DATE_RULES = [
  {
    name: 'iso',
    re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/,
    resolve: (m, now) => ({
      date: now.set({ year: +m[1], month: +m[2], day: +m[3] }).startOf('day'),
      confidence: 1,
    }),
  },
  {
    name: 'day-after-tomorrow',
    re: /\bday after tomorrow\b/,
    resolve: (_m, now) => ({ date: now.plus({ days: 2 }).startOf('day'), confidence: 0.98 }),
  },
  {
    name: 'today',
    re: /\b(today|tonight|this (?:morning|afternoon|evening)|end of day|eod)\b/,
    resolve: (_m, now) => ({ date: now.startOf('day'), confidence: 0.98 }),
  },
  {
    name: 'tomorrow',
    re: /\btomorrow\b/,
    resolve: (_m, now) => ({ date: now.plus({ days: 1 }).startOf('day'), confidence: 0.98 }),
  },
  {
    name: 'yesterday',
    re: /\byesterday\b/,
    resolve: (_m, now) => ({ date: now.minus({ days: 1 }).startOf('day'), confidence: 0.98 }),
  },
  {
    name: 'relative-offset',
    re: new RegExp(
      `\\b(?:in|after)\\s+(\\d+|${Object.keys(NUMBER_WORDS).join('|')})\\s+(day|week|month|hour)s?\\b`
    ),
    resolve: (m, now) => {
      const n = Number(m[1]) || NUMBER_WORDS[m[1]];
      if (!n) return null;
      if (m[2] === 'hour') return { date: now.plus({ hours: n }), confidence: 0.95, exactMoment: true };
      return { date: now.plus({ [`${m[2]}s`]: n }).startOf('day'), confidence: 0.95 };
    },
  },
  {
    name: 'weekday',
    re: new RegExp(`\\b(next|this|coming|upcoming|on)?\\s*(${WEEKDAY_NAMES})\\b`),
    resolve: (m, now) => {
      const coming = nextWeekday(now, WEEKDAYS[m[2]], false);
      // "next Friday" means the Friday a week past the coming one — the usage
      // students actually have in mind.
      return {
        date: m[1] === 'next' ? coming.plus({ weeks: 1 }) : coming,
        confidence: m[1] ? 0.95 : 0.9,
      };
    },
  },
  {
    name: 'weekend',
    re: /\b(this |next |coming )?weekend\b/,
    resolve: (m, now) => {
      const sat = nextWeekday(now, 6, true);
      return { date: m[1]?.trim() === 'next' ? sat.plus({ weeks: 1 }) : sat, confidence: 0.85 };
    },
  },
  {
    name: 'day-month',
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES})\\b`),
    resolve: (m, now) => dayMonth(+m[1], MONTHS[m[2]], now),
  },
  {
    name: 'month-day',
    re: new RegExp(`\\b(${MONTH_NAMES})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`),
    resolve: (m, now) => dayMonth(+m[2], MONTHS[m[1]], now),
  },
  {
    name: 'numeric-date',
    // Indian convention: day first.
    re: /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/,
    resolve: (m, now) => {
      const day = +m[1];
      const month = +m[2];
      if (day > 31 || month > 12) return null;
      const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : now.year;
      let date = now.set({ year, month, day }).startOf('day');
      if (!m[3] && date < now.startOf('day')) date = date.plus({ years: 1 });
      return { date, confidence: 0.85 };
    },
  },
  {
    name: 'end-of-month',
    re: /\bend of (?:the |this )?month\b/,
    resolve: (_m, now) => ({ date: now.endOf('month').startOf('day'), confidence: 0.9 }),
  },
  {
    name: 'next-month',
    re: /\bnext month\b/,
    resolve: (_m, now) => ({ date: now.plus({ months: 1 }).startOf('month'), confidence: 0.5 }),
  },
  {
    name: 'week',
    // No weekday attached — genuinely vague, so low confidence lets a richer
    // reading from the model win.
    re: /\b(next|this|coming) week\b/,
    resolve: (m, now) => ({
      date: m[1] === 'next' ? now.startOf('week').plus({ weeks: 1 }) : now.startOf('week'),
      confidence: 0.5,
    }),
  },
];

function dayMonth(day, month, now) {
  if (!day || !month || day > 31) return null;
  let date = now.set({ month, day }).startOf('day');
  // "5 January" said in December means the January coming up.
  if (date < now.startOf('day')) date = date.plus({ years: 1 });
  return { date, confidence: 0.95 };
}

/**
 * Resolve a natural-language date/time phrase without any model involvement.
 * Returns null when the phrase is not one this resolver understands, which is
 * the signal to fall back to the model's own answer.
 */
export function resolveExpression(expression, now, { defaultTime } = {}) {
  if (!expression || typeof expression !== 'string') return null;
  const text = expression.toLowerCase().trim().replace(/[.,!?]+$/, '');
  if (!text) return null;

  const time = extractTime(text);

  for (const rule of DATE_RULES) {
    const match = text.match(rule.re);
    if (!match) continue;
    const hit = rule.resolve(match, now);
    if (!hit?.date?.isValid) continue;

    if (hit.exactMoment) {
      return { dateTime: hit.date, confidence: hit.confidence, hasExplicitTime: true, rule: rule.name };
    }
    const t = time || defaultTime || null;
    return {
      dateTime: t
        ? hit.date.set({ hour: t.hour, minute: t.minute, second: 0, millisecond: 0 })
        : hit.date,
      confidence: hit.confidence,
      hasExplicitTime: Boolean(time),
      rule: rule.name,
    };
  }

  // A bare time with no date ("at 4 pm") means today, or tomorrow if that
  // moment has already gone past.
  if (time) {
    let candidate = now.set({ hour: time.hour, minute: time.minute, second: 0, millisecond: 0 });
    if (candidate < now) candidate = candidate.plus({ days: 1 });
    return { dateTime: candidate, confidence: 0.8, hasExplicitTime: true, rule: 'bare-time' };
  }

  return null;
}

/** Pull a clock time out of a phrase: "10 am", "4:30pm", "16:00", "evening". */
export function extractTime(text) {
  const clock = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/);
  if (clock) {
    let hour = Number(clock[1]) % 12;
    const minute = Number(clock[2] || 0);
    if (/^p/.test(clock[3])) hour += 12;
    if (hour <= 23 && minute <= 59) return { hour, minute };
  }
  const h24 = text.match(/\b(\d{1,2}):(\d{2})\b/);
  if (h24) {
    const hour = Number(h24[1]);
    const minute = Number(h24[2]);
    if (hour <= 23 && minute <= 59) return { hour, minute };
  }
  const oclock = text.match(/\b(\d{1,2})\s*o'?\s?clock\b/);
  if (oclock) {
    const hour = Number(oclock[1]);
    // College life happens in the daytime: 5 o'clock is 17:00, not 05:00.
    if (hour >= 1 && hour <= 7) return { hour: hour + 12, minute: 0 };
    if (hour <= 23) return { hour, minute: 0 };
  }
  for (const [name, hour, minute] of DAY_PARTS) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return { hour, minute };
  }
  return null;
}

/** Parse the model's own ISO-ish answer into a zoned DateTime. */
export function parseModelDateTime(value, now) {
  if (!value || typeof value !== 'string') return null;
  const zone = now.zoneName;
  const trimmed = value.trim();
  let dt = DateTime.fromISO(trimmed, { zone });
  if (!dt.isValid) dt = DateTime.fromISO(trimmed.replace(' ', 'T'), { zone });
  if (!dt.isValid) return null;
  // Guard against the model inventing a year far from now.
  if (Math.abs(dt.diff(now, 'years').years) > 2) return null;
  return dt;
}
