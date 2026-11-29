import { Router } from 'express';
import { z } from 'zod';
import { Task, TASK_CATEGORIES } from '../models/Task.js';
import { requireUser, asyncRoute } from '../middleware/auth.js';
import { buildDigest, queryTasks } from '../services/taskService.js';
import { syncTaskToCalendar, removeFromCalendar } from '../services/calendarService.js';
import { nowIn } from '../ai/temporal.js';

export const taskRouter = Router();
taskRouter.use(requireUser);

const taskInput = z.object({
  title: z.string().min(1).max(160),
  notes: z.string().max(2000).optional(),
  category: z.enum(TASK_CATEGORIES).optional(),
  course: z.string().max(60).optional(),
  kind: z.enum(['deadline', 'event', 'todo']).optional(),
  dueAt: z.string().datetime({ offset: true }).optional().nullable(),
  startAt: z.string().datetime({ offset: true }).optional().nullable(),
  endAt: z.string().datetime({ offset: true }).optional().nullable(),
  allDay: z.boolean().optional(),
  location: z.string().max(160).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  estimatedMinutes: z.number().int().min(0).max(10080).optional(),
  status: z.enum(['pending', 'in_progress', 'done', 'cancelled']).optional(),
  reminderLeadMinutes: z.array(z.number().int().min(0)).optional(),
});

taskRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const tasks = await queryTasks({
      user: req.user,
      scope: req.query.scope || 'all',
      from: req.query.from,
      to: req.query.to,
      category: req.query.category,
      course: req.query.course,
    });
    res.json({ tasks });
  })
);

taskRouter.get(
  '/digest',
  asyncRoute(async (req, res) => {
    res.json(await buildDigest(req.user));
  })
);

taskRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const input = taskInput.parse(req.body);
    const task = await Task.create({
      ...toDoc(input, req.user),
      user: req.user._id,
      source: { channel: 'manual', confidence: 1 },
    });
    await syncTaskToCalendar(req.user, task).catch(() => {});
    res.status(201).json({ task: task.toJSON() });
  })
);

taskRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const input = taskInput.partial().parse(req.body);
    const task = await Task.findOne({ _id: req.params.id, user: req.user._id });
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    Object.assign(task, toDoc(input, req.user, task));
    if (input.status === 'done' && !task.completedAt) task.completedAt = new Date();
    if (input.status && input.status !== 'done') task.completedAt = undefined;
    await task.save();

    if (task.status === 'cancelled') await removeFromCalendar(req.user, task).catch(() => {});
    else await syncTaskToCalendar(req.user, task).catch(() => {});

    res.json({ task: task.toJSON() });
  })
);

taskRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const task = await Task.findOne({ _id: req.params.id, user: req.user._id });
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    await removeFromCalendar(req.user, task).catch(() => {});
    // Study blocks belong to their exam: deleting the exam takes them with it.
    await Task.deleteMany({ user: req.user._id, parentTask: task._id });
    await task.deleteOne();
    res.json({ ok: true });
  })
);

function toDoc(input, user, existing) {
  const doc = { ...input };
  for (const field of ['dueAt', 'startAt', 'endAt']) {
    if (field in input) doc[field] = input[field] ? new Date(input[field]) : undefined;
  }
  delete doc.reminderLeadMinutes;

  const anchor = doc.startAt || doc.dueAt || existing?.startAt || existing?.dueAt;
  if (input.reminderLeadMinutes && anchor) {
    const now = nowIn(user.timezone).toMillis();
    doc.reminders = input.reminderLeadMinutes
      .map((m) => ({ at: new Date(anchor.getTime() - m * 60000), label: `${m} min before`, sent: false }))
      .filter((r) => r.at.getTime() > now);
  }
  return doc;
}
