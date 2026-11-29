import { DateTime, Interval } from 'luxon';
import { generateJson } from './gemini.js';
import { config } from '../config.js';
import { Task } from '../models/Task.js';
import { nowIn } from './temporal.js';

/**
 * Exam revision planner.
 *
 * The scheduling itself is deterministic: a model asked to "make a study plan"
 * produces a plausible-looking table that collides with the student's classes
 * and ignores how many hours are actually left. So free time is computed from
 * real data — the student's study windows minus everything already in the
 * planner — and the model is used only for the part it is genuinely good at:
 * naming what to revise in each session.
 */

const SESSION_MINUTES = 90;
const BREAK_MINUTES = 15;
const MAX_SESSIONS_PER_DAY = 3;

export async function buildStudyPlan({ user, horizonDays = 14 }) {
  const now = nowIn(user.timezone);
  const horizonEnd = now.plus({ days: horizonDays }).endOf('day');

  const exams = await Task.find({
    user: user._id,
    category: 'exam',
    status: { $in: ['pending', 'in_progress'] },
    $or: [
      { startAt: { $gte: now.toJSDate(), $lte: horizonEnd.toJSDate() } },
      { dueAt: { $gte: now.toJSDate(), $lte: horizonEnd.toJSDate() } },
    ],
  })
    .sort({ startAt: 1, dueAt: 1 })
    .lean();

  if (!exams.length) {
    return { exams: [], sessions: [], message: 'No exams scheduled in the next two weeks.' };
  }

  const busy = await loadBusyIntervals(user, now, horizonEnd);
  const free = buildFreeSlots({ user, now, horizonEnd, busy });
  const topicsByExam = await suggestTopics(exams, user);

  const sessions = allocate({ exams, free, now, topicsByExam, timezone: user.timezone });

  return {
    exams: exams.map((e) => ({
      id: String(e._id),
      title: e.title,
      course: e.course,
      at: e.startAt || e.dueAt,
    })),
    sessions,
    totalMinutes: sessions.length * SESSION_MINUTES,
    message: sessions.length
      ? `${sessions.length} revision sessions across ${new Set(sessions.map((s) => s.day)).size} days.`
      : 'There is no free time left in your study windows before these exams.',
  };
}

/** Everything already occupying time: scheduled events and generated blocks. */
async function loadBusyIntervals(user, from, to) {
  const tasks = await Task.find({
    user: user._id,
    status: { $in: ['pending', 'in_progress'] },
    startAt: { $gte: from.minus({ days: 1 }).toJSDate(), $lte: to.toJSDate() },
  })
    .select('startAt endAt estimatedMinutes')
    .lean();

  return tasks
    .filter((t) => t.startAt)
    .map((t) => {
      const start = DateTime.fromJSDate(t.startAt, { zone: from.zoneName });
      const end = t.endAt
        ? DateTime.fromJSDate(t.endAt, { zone: from.zoneName })
        : start.plus({ minutes: t.estimatedMinutes || 60 });
      return Interval.fromDateTimes(start, end);
    })
    .filter((i) => i.isValid);
}

/** Study windows for each day, minus class hours and anything already booked. */
function buildFreeSlots({ user, now, horizonEnd, busy }) {
  const slots = [];
  for (let day = now.startOf('day'); day <= horizonEnd; day = day.plus({ days: 1 })) {
    for (const window of user.preferences.studyWindows) {
      const [sh, sm] = window.start.split(':').map(Number);
      const [eh, em] = window.end.split(':').map(Number);
      let start = day.set({ hour: sh, minute: sm, second: 0, millisecond: 0 });
      const end = day.set({ hour: eh, minute: em, second: 0, millisecond: 0 });
      if (end <= start) continue;
      // Never schedule into the past, and give the student 30 minutes' notice.
      if (start < now) start = now.plus({ minutes: 30 }).startOf('minute');
      if (start >= end) continue;

      let candidates = [Interval.fromDateTimes(start, end)];
      for (const b of busy) {
        candidates = candidates.flatMap((c) => (c.overlaps(b) ? c.difference(b) : [c]));
      }
      for (const c of candidates) {
        if (c.length('minutes') >= SESSION_MINUTES) slots.push(c);
      }
    }
  }
  return slots.sort((a, b) => a.start - b.start);
}

/**
 * Allocate sessions to free slots.
 *
 * Two rules do the real work:
 *  - a session only counts for an exam that has not happened yet, so nothing
 *    is scheduled after the thing it prepares for;
 *  - within a day, the nearest exam gets first claim, which produces natural
 *    cramming towards a deadline while still leaving early passes for later
 *    exams.
 */
function allocate({ exams, free, now, topicsByExam, timezone }) {
  const targets = exams
    .map((e) => ({
      exam: e,
      at: DateTime.fromJSDate(e.startAt || e.dueAt, { zone: timezone }),
      // Roughly six sessions per exam, scaled down when time is short.
      remaining: 6,
      used: 0,
    }))
    .filter((t) => t.at > now);

  const sessions = [];
  const perDay = new Map();

  for (const slot of free) {
    let cursor = slot.start;
    while (slot.end.diff(cursor, 'minutes').minutes >= SESSION_MINUTES) {
      const dayKey = cursor.toISODate();
      if ((perDay.get(dayKey) || 0) >= MAX_SESSIONS_PER_DAY) break;

      const eligible = targets
        .filter((t) => t.remaining > 0 && t.at > cursor.plus({ minutes: SESSION_MINUTES }))
        .sort((a, b) => {
          // Nearest exam first, but do not let one exam monopolise a day.
          const aToday = sessions.filter((s) => s.day === dayKey && s.examId === String(a.exam._id)).length;
          const bToday = sessions.filter((s) => s.day === dayKey && s.examId === String(b.exam._id)).length;
          if (aToday !== bToday) return aToday - bToday;
          return a.at - b.at;
        });

      const target = eligible[0];
      if (!target) break;

      const topics = topicsByExam.get(String(target.exam._id)) || [];
      const topic = topics[target.used % Math.max(topics.length, 1)] || null;
      const end = cursor.plus({ minutes: SESSION_MINUTES });

      sessions.push({
        examId: String(target.exam._id),
        examTitle: target.exam.title,
        course: target.exam.course || '',
        title: topic
          ? `Revise ${target.exam.course || target.exam.title}: ${topic}`
          : `Revise ${target.exam.course || target.exam.title}`,
        startAt: cursor.toISO(),
        endAt: end.toISO(),
        day: dayKey,
        minutes: SESSION_MINUTES,
      });

      target.remaining -= 1;
      target.used += 1;
      perDay.set(dayKey, (perDay.get(dayKey) || 0) + 1);
      cursor = end.plus({ minutes: BREAK_MINUTES });
    }
  }

  return sessions;
}

const TOPIC_SCHEMA = {
  type: 'object',
  properties: {
    plans: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          examId: { type: 'string' },
          topics: {
            type: 'array',
            items: { type: 'string' },
            description: '4-6 revision topics, ordered foundations first, each under 6 words.',
          },
        },
        required: ['examId', 'topics'],
      },
    },
  },
  required: ['plans'],
};

/** Ask Gemini what to revise. Failure here degrades the plan, it does not break it. */
async function suggestTopics(exams, user) {
  const map = new Map();
  if (!config.gemini.enabled) return map;

  try {
    const list = exams
      .map((e) => `- examId ${e._id}: ${e.title}${e.course ? ` (course: ${e.course})` : ''}`)
      .join('\n');

    const { data } = await generateJson({
      systemInstruction:
        'You are an academic tutor for Indian undergraduate engineering students. For each exam, list the revision topics a student should cover, ordered so that foundations come before applications. Use the standard syllabus for the named subject. Be specific ("Normalization & BCNF", not "Chapter 2"). If the subject is unclear, return a single topic "Full syllabus pass".',
      contents: [
        {
          role: 'user',
          parts: [{ text: `Student: ${user.name}.\nUpcoming exams:\n${list}` }],
        },
      ],
      schema: TOPIC_SCHEMA,
      temperature: 0.4,
      maxOutputTokens: 1024,
    });

    for (const plan of data.plans || []) {
      if (plan.examId && Array.isArray(plan.topics)) {
        map.set(String(plan.examId), plan.topics.filter((t) => typeof t === 'string').slice(0, 6));
      }
    }
  } catch (err) {
    console.error('[planner] topic suggestion failed:', err.message);
  }
  return map;
}
