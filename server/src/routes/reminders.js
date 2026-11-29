import { Router } from 'express';
import { Task } from '../models/Task.js';
import { requireUser, asyncRoute } from '../middleware/auth.js';

export const reminderRouter = Router();
reminderRouter.use(requireUser);

/**
 * Reminders the client should show now.
 *
 * Pull rather than push: browser notifications only exist while a tab is
 * open, so the client polls and this endpoint hands over anything due,
 * marking it sent so it fires once across however many tabs are open.
 */
reminderRouter.get(
  '/due',
  asyncRoute(async (req, res) => {
    const now = new Date();
    const tasks = await Task.find({
      user: req.user._id,
      status: { $in: ['pending', 'in_progress'] },
      reminders: { $elemMatch: { sent: false, at: { $lte: now } } },
    }).limit(20);

    const due = [];
    for (const task of tasks) {
      let changed = false;
      for (const reminder of task.reminders) {
        if (!reminder.sent && reminder.at <= now) {
          reminder.sent = true;
          changed = true;
          due.push({
            taskId: String(task._id),
            title: task.title,
            course: task.course,
            category: task.category,
            label: reminder.label,
            kind: task.kind,
            at: task.startAt || task.dueAt,
          });
        }
      }
      if (changed) await task.save();
    }

    res.json({ due, serverTime: now.toISOString() });
  })
);

/** Upcoming, not-yet-fired reminders — shown in the UI so nothing is a surprise. */
reminderRouter.get(
  '/upcoming',
  asyncRoute(async (req, res) => {
    const tasks = await Task.find({
      user: req.user._id,
      status: { $in: ['pending', 'in_progress'] },
      reminders: { $elemMatch: { sent: false } },
    })
      .select('title course category reminders startAt dueAt')
      .limit(50)
      .lean();

    const upcoming = tasks
      .flatMap((t) =>
        t.reminders
          .filter((r) => !r.sent)
          .map((r) => ({ taskId: String(t._id), title: t.title, label: r.label, at: r.at }))
      )
      .sort((a, b) => new Date(a.at) - new Date(b.at))
      .slice(0, 20);

    res.json({ upcoming });
  })
);
