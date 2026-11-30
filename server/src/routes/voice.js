import { Router } from 'express';
import { z } from 'zod';
import { interpretUtterance } from '../ai/interpret.js';
import { Interaction } from '../models/Interaction.js';
import { applyPlan, queryTasks } from '../services/taskService.js';
import { requireUser, asyncRoute } from '../middleware/auth.js';

export const voiceRouter = Router();
voiceRouter.use(requireUser);

const utteranceSchema = z.object({
  transcript: z.string().min(1).max(2000),
  channel: z.enum(['voice', 'text']).default('voice'),
  autoApply: z.boolean().default(false),
  conversation: z
    .array(
      z.object({
        role: z.enum(['user', 'agent']),
        text: z.string().min(1).max(2000),
      })
    )
    .max(12)
    .optional(),
});

/**
 * Interpret an utterance and return a proposal.
 *
 * The write is a second, explicit call. `autoApply` exists for the high
 * confidence path the UI opts into, and even then anything with a blocking
 * issue still comes back for review.
 */
voiceRouter.post(
  '/interpret',
  asyncRoute(async (req, res) => {
    const { transcript, channel, autoApply, conversation } = utteranceSchema.parse(req.body);

    const plan = await interpretUtterance({ user: req.user, transcript, channel, conversation });

    const interaction = await Interaction.create({
      user: req.user._id,
      transcript,
      channel,
      intent: plan.intent,
      confidence: plan.confidence,
      reply: plan.reply,
      plan,
      latencyMs: plan.meta.latencyMs,
      status: plan.intent === 'query' ? 'answered' : 'pending_confirmation',
    });

    // Questions are answered immediately — there is nothing to confirm.
    if (plan.intent === 'query') {
      const tasks = await queryTasks({ user: req.user, ...(plan.query || { scope: 'today' }) });
      return res.json({ interactionId: interaction.id, ...plan, results: tasks });
    }

    const safeToAutoApply =
      autoApply &&
      !plan.needsClarification &&
      plan.operations.length > 0 &&
      plan.operations.every((op) => !op.issues.some((i) => i.blocking));

    if (safeToAutoApply) {
      const results = await applyPlan({ user: req.user, plan, transcript });
      interaction.status = 'applied';
      interaction.appliedTaskIds = results.filter((r) => r.task).map((r) => r.task.id);
      await interaction.save();
      return res.json({ interactionId: interaction.id, ...plan, applied: true, results });
    }

    return res.json({ interactionId: interaction.id, ...plan, applied: false });
  })
);

const confirmSchema = z.object({
  interactionId: z.string(),
  // The UI may hand back edited operations after the student fixed a date.
  operations: z.array(z.any()).optional(),
});

voiceRouter.post(
  '/confirm',
  asyncRoute(async (req, res) => {
    const { interactionId, operations } = confirmSchema.parse(req.body);
    const interaction = await Interaction.findOne({ _id: interactionId, user: req.user._id });
    if (!interaction) return res.status(404).json({ error: 'That suggestion has expired.' });
    if (interaction.status === 'applied') {
      return res.status(409).json({ error: 'Already saved.' });
    }

    const plan = { ...interaction.plan, ...(operations ? { operations } : {}) };
    const results = await applyPlan({ user: req.user, plan, transcript: interaction.transcript });

    interaction.status = 'applied';
    interaction.plan = plan;
    interaction.appliedTaskIds = results.filter((r) => r.task).map((r) => r.task.id);
    await interaction.save();

    res.json({ results });
  })
);

voiceRouter.post(
  '/discard',
  asyncRoute(async (req, res) => {
    await Interaction.updateOne(
      { _id: req.body.interactionId, user: req.user._id, status: 'pending_confirmation' },
      { $set: { status: 'discarded' } }
    );
    res.json({ ok: true });
  })
);

voiceRouter.get(
  '/history',
  asyncRoute(async (req, res) => {
    const items = await Interaction.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    res.json({
      items: items.reverse().map((i) => ({
        id: String(i._id),
        transcript: i.transcript,
        reply: i.reply,
        intent: i.intent,
        confidence: i.confidence,
        status: i.status,
        createdAt: i.createdAt,
      })),
    });
  })
);
