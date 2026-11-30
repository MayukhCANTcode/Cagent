import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { connectDb } from './db.js';
import { authRouter } from './routes/auth.js';
import { voiceRouter } from './routes/voice.js';
import { taskRouter } from './routes/tasks.js';
import { plannerRouter } from './routes/planner.js';
import { calendarRouter } from './routes/calendar.js';
import { reminderRouter } from './routes/reminders.js';
import { emailRouter } from './routes/email.js';
import { notFound, errorHandler } from './middleware/error.js';

const app = express();

app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: '256kb' }));

app.get('/api/health', (req, res) =>
  res.json({
    ok: true,
    ai: config.gemini.enabled ? config.gemini.model : 'heuristic-fallback',
    calendar: config.google.enabled,
  })
);

app.use('/api/auth', authRouter);
app.use('/api/voice', voiceRouter);
app.use('/api/tasks', taskRouter);
app.use('/api/planner', plannerRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/reminders', reminderRouter);
app.use('/api/email', emailRouter);

app.use(notFound);
app.use(errorHandler);

connectDb()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`[server] Cagent API on http://localhost:${config.port}`);
      if (!config.gemini.enabled) {
        console.warn('[server] GEMINI_API_KEY not set — using the rule-based fallback interpreter.');
      }
      if (!config.google.enabled) {
        console.warn('[server] Google Calendar not configured — calendar sync disabled.');
      }
    });
  })
  .catch((err) => {
    console.error('[server] could not start:', err.message);
    process.exit(1);
  });
