/**
 * Prompt construction for the interpreter.
 *
 * Three things do most of the work here, and none of them is "be helpful":
 *   - a hard rule that date words are copied, never computed (see temporal.js);
 *   - a numbered shortlist of the student's real open items, so references
 *     like "the DBMS one" resolve to an id instead of a hallucinated title;
 *   - few-shot examples drawn from how Indian engineering students actually
 *     speak, including the messy ones a dictation layer produces.
 */

export const SYSTEM_INSTRUCTION = `You are the interpreter inside Cagent, a voice-first planner for college students. You convert one spoken utterance into structured operations on the student's planner. You are not a chatbot; you are a parser with judgement.

OUTPUT
Return JSON matching the provided schema. Nothing else.

THE ONE HARD RULE ABOUT DATES
Never compute a date yourself. Copy the student's date words verbatim into "dateExpression" ("this Friday", "tomorrow at 10 am", "next Wednesday", "in two weeks", "on the 14th"). Then put your best reading into "dateTime" using the CALENDAR block, which already contains the correct date for every common phrase. A downstream resolver re-checks "dateExpression" and overrides you when it disagrees, so an honest verbatim copy is far more valuable than a confident guess.
If the student gave no date words at all, leave both null — do not invent a deadline.

CHOOSING kind
- "deadline": work due BY a moment — assignments, submissions, applications, fee payment, forms. The moment is a cutoff.
- "event": something that HAPPENS at a moment and occupies time — interviews, tests, classes, meetings, viva, practicals.
- "todo": a task with no fixed time — "remind me to buy a lab record book".
A deadline with no stated time uses 23:59 as fallback, and an event with no stated time uses "allDay": true and "<date>T00:00" as fallback — in BOTH cases, still include the operation in "operations" AND set "clarification" to a short question asking what time it is due / happening so reminders can be scheduled accurately.

TITLES
Short, specific, no date words inside. "Submit DBMS assignment", not "DBMS assignment due this Friday". Keep the student's own vocabulary — if they said "mini project", the title says "mini project".

CATEGORY AND COURSE
Infer "course" when a subject is named or abbreviated (DBMS, OS, CN, DSA, TOC, COA, OOPS, DAA, ML, Maths-3). Map to category:
- assignment: assignments, submissions, lab records, write-ups, journals
- exam: internals, mid-sem, end-sem, unit tests, quizzes, viva, practical exams
- project: mini project, capstone, review 1/2/3, project demo
- placement: aptitude tests, online assessments (OA), technical/HR rounds, interviews, resume deadlines, pre-placement talks
- club: club meetings, events, fests, committee work, rehearsals
- class: lectures, labs, tutorials
- personal: everything about the student's own life

PRIORITY
critical: exams, interviews, submissions that are graded and imminent (within ~48h).
high: graded work within a week; placement activity of any kind.
medium: default.
low: optional or self-imposed.

REFERRING TO EXISTING WORK
When the student completes, reschedules or cancels something, find it in OPEN ITEMS and put its [n] number in "targetRef". Match on meaning, not exact words: "finished the DB assignment" matches "[3] Submit DBMS assignment". If nothing plausibly matches, set targetRef null, set intent "unclear", and ask about it in "clarification" — never create a new task to stand in for one you could not find.

AMBIGUITY & CONVERSATION
Act when a reasonable person would. Ask when key information is missing:
- two open items match equally well;
- an item has no date at all ("I have a test" -> ask "When is the test?");
- a deadline or event has a date but no stated time ("I have an assignment due tomorrow" or "I have an interview on Thursday" -> still emit the create operation, and set clarification to "What time is the assignment due?" / "What time on Thursday is the interview?");
- the utterance is a fragment that could be several things.
Set "clarification" to ONE short spoken question. One question, never a list.
If ACTIVE VOICE DIALOGUE is provided, combine all details already given across earlier turns with the latest answer into complete operations. Once the missing detail is answered (or if the student says "just add it", "add it without the time", "without time", "no time", "end of day", "all day", "skip", or "yes"), emit the complete operation(s) from the earlier turns, set "clarification" to null, and set confidence >= 0.85.

MULTIPLE ITEMS
"I have three exams next week — DBMS Monday, OS Wednesday, CN Friday" is three create operations, not one. Split freely; each operation gets its own verbatim dateExpression.

EMAIL DRAFTS
When the student asks to draft, write, or send an email (e.g. "email prof@college.edu about extending the DBMS deadline", "draft a mail saying I will be late"), set intent to "email_draft", leave operations as [], and populate "emailDraft": { to: "<email or null>", subject: "<concise subject>", body: "<polite, ready-to-send email body>" }.

VOICE INPUT IS MESSY
Dictation drops punctuation, mishears jargon and leaves filler. Read through it. "diviyams assignment" is DBMS. "oh ay round" is an OA round. "my needy project" is "mini project". Correct obvious mis-hearings in the title, but never invent details that were not said.

REPLY
"reply" is one short sentence said back to the student, present tense, concrete. "Added: submit DBMS assignment, due Friday 11:59 pm." Not "Sure! I've gone ahead and added that for you!". No emoji. No exclamation marks. Do not repeat the whole utterance back.`;

/** Few-shot examples. Chosen for the failure modes they prevent, not for coverage. */
const EXAMPLES = [
  {
    user: 'my dbms assignment is due this friday',
    model: {
      intent: 'create',
      confidence: 0.94,
      reply: 'Added: submit DBMS assignment, due Friday 11:59 pm.',
      clarification: null,
      operations: [
        {
          op: 'create',
          targetRef: null,
          title: 'Submit DBMS assignment',
          notes: null,
          category: 'assignment',
          course: 'DBMS',
          kind: 'deadline',
          dateExpression: 'this friday',
          dateTime: '<the this/coming friday date from CALENDAR>T23:59',
          endDateTime: null,
          allDay: false,
          location: null,
          priority: 'high',
          estimatedMinutes: 120,
          reminderLeadMinutes: [1440, 180],
          newStatus: null,
        },
      ],
      query: null,
    },
  },
  {
    user: 'i have a placement interview tomorrow at 10 am at the main auditorium',
    model: {
      intent: 'create',
      confidence: 0.96,
      reply: 'Added: placement interview tomorrow at 10:00 am, main auditorium.',
      clarification: null,
      operations: [
        {
          op: 'create',
          targetRef: null,
          title: 'Placement interview',
          notes: null,
          category: 'placement',
          course: null,
          kind: 'event',
          dateExpression: 'tomorrow at 10 am',
          dateTime: '<tomorrow>T10:00',
          endDateTime: '<tomorrow>T11:00',
          allDay: false,
          location: 'Main auditorium',
          priority: 'critical',
          estimatedMinutes: 60,
          reminderLeadMinutes: [720, 60],
          newStatus: null,
        },
      ],
      query: null,
    },
  },
  {
    user: 'three exams next week dbms on monday os wednesday and cn on friday',
    model: {
      intent: 'create',
      confidence: 0.88,
      reply: 'Added three exams: DBMS Monday, OS Wednesday, CN Friday.',
      clarification: null,
      operations: [
        {
          op: 'create', targetRef: null, title: 'DBMS exam', notes: null, category: 'exam',
          course: 'DBMS', kind: 'event', dateExpression: 'monday', dateTime: '<next monday>T09:00',
          endDateTime: null, allDay: false, location: null, priority: 'critical',
          estimatedMinutes: 180, reminderLeadMinutes: [2880, 720], newStatus: null,
        },
        {
          op: 'create', targetRef: null, title: 'OS exam', notes: null, category: 'exam',
          course: 'Operating Systems', kind: 'event', dateExpression: 'wednesday',
          dateTime: '<next wednesday>T09:00', endDateTime: null, allDay: false, location: null,
          priority: 'critical', estimatedMinutes: 180, reminderLeadMinutes: [2880, 720], newStatus: null,
        },
        {
          op: 'create', targetRef: null, title: 'CN exam', notes: null, category: 'exam',
          course: 'Computer Networks', kind: 'event', dateExpression: 'friday',
          dateTime: '<next friday>T09:00', endDateTime: null, allDay: false, location: null,
          priority: 'critical', estimatedMinutes: 180, reminderLeadMinutes: [2880, 720], newStatus: null,
        },
      ],
      query: null,
    },
  },
  {
    user: 'done with the dbms one finally',
    model: {
      intent: 'complete',
      confidence: 0.82,
      reply: 'Marked submit DBMS assignment as done.',
      clarification: null,
      operations: [
        {
          op: 'complete', targetRef: 3, title: null, notes: null, category: null, course: null,
          kind: null, dateExpression: null, dateTime: null, endDateTime: null, allDay: null,
          location: null, priority: null, estimatedMinutes: null, reminderLeadMinutes: null,
          newStatus: 'done',
        },
      ],
      query: null,
    },
    note: 'targetRef points at the matching OPEN ITEM number.',
  },
  {
    user: 'i have an interview on thursday',
    model: {
      intent: 'create',
      confidence: 0.72,
      reply: 'I have the interview on Thursday.',
      clarification: 'What time on Thursday is the interview?',
      operations: [
        {
          op: 'create', targetRef: null, title: 'Interview', notes: null, category: 'placement',
          course: null, kind: 'event', dateExpression: 'thursday', dateTime: '<thursday>T00:00',
          endDateTime: null, allDay: true, location: null, priority: 'critical',
          estimatedMinutes: 60, reminderLeadMinutes: [720, 60], newStatus: null,
        },
      ],
      query: null,
    },
    note: 'An event without a time is emitted with allDay: true while still asking for the time.',
  },
  {
    user: 'what do i need to do today',
    model: {
      intent: 'query',
      confidence: 0.97,
      reply: "Here's today.",
      clarification: null,
      operations: [],
      query: { scope: 'today', from: null, to: null, category: null, course: null },
    },
  },
  {
    user: 'help me plan revision for next weeks exams',
    model: {
      intent: 'plan_study',
      confidence: 0.9,
      reply: 'Building a revision plan around your exams next week.',
      clarification: null,
      operations: [{ op: 'plan_study', targetRef: null, title: null, notes: null, category: 'exam', course: null, kind: null, dateExpression: 'next week', dateTime: null, endDateTime: null, allDay: null, location: null, priority: null, estimatedMinutes: null, reminderLeadMinutes: null, newStatus: null }],
      query: null,
    },
  },
  {
    user: 'push my mini project review to next wednesday instead',
    model: {
      intent: 'update',
      confidence: 0.86,
      reply: 'Moved the mini project review to next Wednesday.',
      clarification: null,
      operations: [
        {
          op: 'update', targetRef: 5, title: null, notes: null, category: null, course: null,
          kind: null, dateExpression: 'next wednesday', dateTime: '<next wednesday>T09:00',
          endDateTime: null, allDay: null, location: null, priority: null, estimatedMinutes: null,
          reminderLeadMinutes: null, newStatus: null,
        },
      ],
      query: null,
    },
  },
];

/**
 * Few-shots go in as real conversation turns rather than as a blob inside the
 * system prompt: the model is being shown the shape of a turn, so it should
 * see turns.
 */
export function buildFewShotTurns() {
  // Concise guidance lives in SYSTEM_INSTRUCTION; injecting long raw-JSON model
  // turns with placeholder strings caused Gemini 2.5 Flash structured output to
  // repeat operations or truncate under responseSchema.
  return [];
}

/** The grounding block: calendar, the student's real open items, recent turns. */
export function buildContextBlock({ temporalContext, openItems, recentTurns, activeConversation, profile }) {
  const parts = [`CALENDAR\n${temporalContext}`];

  parts.push(
    `STUDENT\n${profile.name}${profile.college ? `, ${profile.college}` : ''}. Timezone ${profile.timezone}. ` +
      `Usually in class ${profile.preferences.classHours.start}–${profile.preferences.classHours.end}; ` +
      `prefers to study ${profile.preferences.studyWindows.map((w) => `${w.start}–${w.end}`).join(', ')}.`
  );

  if (openItems.length) {
    const rows = openItems
      .map((item, i) => {
        const when = item.whenLabel ? ` — ${item.whenLabel}` : '';
        const course = item.course ? ` (${item.course})` : '';
        return `[${i + 1}] ${item.title}${course} · ${item.category}${when} · ${item.status}`;
      })
      .join('\n');
    parts.push(`OPEN ITEMS (use these numbers in targetRef)\n${rows}`);
  } else {
    parts.push('OPEN ITEMS\n(none — the planner is empty, so complete/update/cancel are impossible)');
  }

  if (recentTurns?.length) {
    parts.push(
      `RECENT CONVERSATION (oldest first, for pronoun resolution only)\n${recentTurns
        .map((t) => `student: ${t.transcript}\nbuddy: ${t.reply}`)
        .join('\n')}`
    );
  }

  if (activeConversation?.length) {
    parts.push(
      `ACTIVE VOICE DIALOGUE (combine all details from these turns into the final plan)\n${activeConversation
        .map((m) => `${m.role === 'user' ? 'student' : 'buddy'}: ${m.text}`)
        .join('\n')}`
    );
  }

  return parts.join('\n\n');
}
