import { Router } from 'express';
import { z } from 'zod';
import { buildStudyPlan } from '../ai/studyPlanner.js';
import { Task } from '../models/Task.js';
import { requireUser, asyncRoute } from '../middleware/auth.js';
import { syncTaskToCalendar } from '../services/calendarService.js';

export const plannerRouter = Router();
plannerRouter.use(requireUser);

plannerRouter.get(
  '/study',
  asyncRoute(async (req, res) => {
    const horizonDays = Math.min(Number(req.query.horizonDays) || 14, 45);
    res.json(await buildStudyPlan({ user: req.user, horizonDays }));
  })
);

const applySchema = z.object({
  sessions: z
    .array(
      z.object({
        examId: z.string(),
        title: z.string(),
        startAt: z.string(),
        endAt: z.string(),
        course: z.string().optional(),
      })
    )
    .min(1),
});

plannerRouter.post(
  '/study/apply',
  asyncRoute(async (req, res) => {
    const { sessions } = applySchema.parse(req.body);

    // Replacing a plan rather than stacking on top of the last one: generated
    // blocks are disposable, anything the student touched is not.
    const examIds = [...new Set(sessions.map((s) => s.examId))];
    await Task.deleteMany({
      user: req.user._id,
      generated: true,
      status: 'pending',
      parentTask: { $in: examIds },
    });

    const created = await Task.insertMany(
      sessions.map((s) => ({
        user: req.user._id,
        title: s.title,
        category: 'exam',
        course: s.course || '',
        kind: 'event',
        startAt: new Date(s.startAt),
        endAt: new Date(s.endAt),
        priority: 'high',
        estimatedMinutes: Math.round((new Date(s.endAt) - new Date(s.startAt)) / 60000),
        parentTask: s.examId,
        generated: true,
        source: { channel: 'planner', confidence: 1 },
      }))
    );

    for (const task of created) {
      await syncTaskToCalendar(req.user, task).catch(() => {});
    }

    res.status(201).json({ created: created.length, tasks: created.map((t) => t.toJSON()) });
  })
);
