# Cagent

**Speak it. Schedule it. Get it done.**

A voice-first productivity assistant for college students. Say what is due; Cagent works out
the date, the subject, the priority and the reminders, then puts it in your planner and your
Google Calendar.

```
"My DBMS assignment is due this Friday"
"Placement interview tomorrow at 10 am in the main auditorium"
"Three exams next week — DBMS Monday, OS Wednesday, CN Friday"
"I finished the mini project report"
"What are my priorities for today?"
```

---

## Stack

| Layer | Choice |
|---|---|
| Voice input | Wispr Flow (system dictation) + Web Speech API fallback |
| Frontend | React 18 + Tailwind CSS v4 (Vite) |
| Backend | Node.js + Express |
| Database | MongoDB (Mongoose) |
| AI / intent extraction | Gemini (`gemini-2.5-flash`, structured output) |
| Calendar | Google Calendar API (OAuth 2.0) |
| Notifications | Browser Notifications API |

---

## Running it

### Option 1: Docker Compose (recommended on a fresh clone)

Requires [Docker](https://www.docker.com/). Starts MongoDB, the API (`http://localhost:4100`), and the web app (`http://localhost:5173`) in one command — even without a `.env` file (it falls back to the offline parser until `GEMINI_API_KEY` is supplied):

```bash
cp .env.example .env         # optional: add GEMINI_API_KEY and Google OAuth keys
docker compose up --build
```

### Option 2: Local Node.js

Requirements: Node 20+, a MongoDB you can reach (local or Atlas).

```bash
# 1. API
cd server
cp .env.example .env         # add GEMINI_API_KEY; the rest has working defaults
npm install
npm run seed                 # optional: a realistic demo week
npm run dev                  # http://localhost:4100

# 2. Web
cd ../client
npm install
npm run dev                  # http://localhost:5173
```

Sign in with **Continue with Google** (auto-connects Calendar + Gmail Drafts) or any name and email.

```bash
cd server && npm test        # date-resolution test suite
```

### Environment Variables & API Keys

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `4100` | Express API port |
| `CLIENT_ORIGIN` | No | `http://localhost:5173` | Frontend URL for CORS & OAuth redirects |
| `JWT_SECRET` | Recommended | `cagent-dev-secret` | Secret used to sign session tokens |
| `MONGODB_URI` | No | `mongodb://127.0.0.1:27017/campusbuddy` (Docker: `mongodb://mongo:27017/campusbuddy`) | MongoDB connection string |
| `GEMINI_API_KEY` | Recommended | `""` | Google Gemini key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Without it, the rule-based parser runs instead. |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model ID |
| `GOOGLE_CLIENT_ID` | Optional | `""` | Google OAuth 2.0 Web Client ID (for Google Sign-In, Calendar sync, and Gmail Drafts) |
| `GOOGLE_CLIENT_SECRET` | Optional | `""` | Google OAuth 2.0 Client Secret |
| `GOOGLE_REDIRECT_URI` | No | `http://localhost:4100/api/calendar/callback` | Authorized redirect URI configured in Google Cloud Console |

**Setting up Google OAuth (Calendar + Gmail Drafts):** Create a Web Application OAuth client in [Google Cloud Console](https://console.cloud.google.com/), enable **Google Calendar API** and **Gmail API**, add `http://localhost:4100/api/calendar/callback` as an Authorized redirect URI, add your email under **Audience → Test users** while in Testing mode, and paste `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` into `.env`.

---

## How the AI actually works

The hard part of this product is not "call an LLM". It is that a misheard deadline is worse than
no deadline. Four things follow from that.

### 1. Dates are not left to the model

Language models are fluent and are bad at calendar arithmetic — "next Wednesday" comes back off by
seven days often enough to matter. So dates go through three layers
([`ai/temporal.js`](server/src/ai/temporal.js)):

1. The prompt carries a **pre-computed calendar** — today, tomorrow, every weekday's next and
   following occurrence, this week, next week, this weekend, end of month — so the model reads a
   date instead of counting days.
2. The model must copy the student's date words **verbatim** into `dateExpression`. Paraphrasing
   is explicitly forbidden.
3. That phrase is re-resolved in plain code against an ordered rule table. Where the resolver is
   confident and disagrees, **the resolver wins**, and the UI says the date was corrected.

Eleven tests pin this down, including the ones that matter: `this friday` ≠ `next friday`, a
weekday that has already passed rolls forward, deadlines default to 23:59, `05/01` is day-first,
and anything unrecognised returns `null` rather than a guess.

### 2. References resolve to real rows, never to invented ones

"Done with the DBMS one" has to find an existing task. The prompt carries a **numbered shortlist**
of the student's actual open items and the model returns an index, not a title. If the index is
missing, a token-overlap scorer takes over — and if two items score within a hair of each other,
it refuses and asks instead of picking. A completion can never create a new task to stand in for
one it could not find.

### 3. Nothing is written without confirmation

Every utterance produces a **proposal**: resolved dates, inferred category and priority, a
reminder ladder, and any issues worth flagging. The student sees how each date was read and from
which words, can edit it inline, and confirms. Blocking issues — an event with no time, a
reference that matched nothing — disable the confirm button and surface one question, never a
list.

### 4. Scheduling is arithmetic, not prose

The revision planner ([`ai/studyPlanner.js`](server/src/ai/studyPlanner.js)) computes real free
time: the student's study windows, minus everything already in the planner, interval by interval.
Sessions are 90 minutes, capped at three a day, never scheduled after the exam they prepare for,
and rotated so one exam cannot monopolise a day. Gemini is used for one thing only — naming what
to revise in each session — and when that call fails the plan still comes out, just with generic
titles.

Everywhere else the model is treated the same way: structured output enforced by
`responseSchema`, validated again with Zod on arrival, retried with backoff on 429/5xx, and backed
by a rule-based interpreter ([`ai/heuristic.js`](server/src/ai/heuristic.js)) that produces the
identical plan shape when Gemini is unavailable.

---

## Voice input

Wispr Flow is an OS-level dictation layer — it types into whatever field has focus, with no web
SDK to integrate. Cagent is built for that: the composer is a plain focused textarea, and
dictated text is recognised by its signature (whole phrases arriving in one input event rather
than character by character) so the UI can acknowledge it. Students without Wispr Flow get the
browser's own `SpeechRecognition` behind the mic button. Both paths end in the same transcript
string.

---

## Feature map

| Spec feature | Where it lives |
|---|---|
| Voice-to-calendar | `VoiceConsole` → `/api/voice/interpret` → `calendarService` |
| Smart assignment reminders | reminder ladder in `ai/interpret.js`, delivered by `routes/reminders.js` |
| Daily student planner | `buildDigest` in `services/taskService.js` — scored, not merely sorted |
| Exam preparation planner | `ai/studyPlanner.js` + the **Revision** tab |
| Placement tracker | `placement` category, auto-assigned critical priority |
| Task completion by voice | `complete` intent with shortlist-based reference resolution |

### API

```
POST /api/auth/session          sign in / sign up
GET  /api/auth/me               profile + preferences
POST /api/voice/interpret       utterance → proposal
POST /api/voice/confirm         commit a proposal (optionally edited)
GET  /api/tasks  /digest        planner data, today's brief
GET  /api/planner/study         preview a revision plan
POST /api/planner/study/apply   commit it
GET  /api/calendar/connect      Google OAuth
GET  /api/reminders/due         reminders that have come due
```

---

## Known limits

- Reminders fire while a tab is open; true background delivery needs a service worker and push
  subscriptions.
- Calendar sync is one-way (Cagent → Google). Edits made in Google are not read back.
- Sign-in is passwordless by design for the MVP; add a real identity provider before any
  deployment that holds more than demo data.
