import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { User } from '../models/User.js';
import { signToken, requireUser, asyncRoute } from '../middleware/auth.js';
import { authUrl } from '../services/calendarService.js';

export const authRouter = Router();

authRouter.get(
  '/google',
  asyncRoute(async (req, res) => {
    if (!config.google.enabled) {
      return res.status(503).json({ error: 'Google sign-in is not configured on this server.' });
    }
    const timezone = typeof req.query.timezone === 'string' && req.query.timezone ? req.query.timezone : 'Asia/Kolkata';
    const state = jwt.sign({ mode: 'login', timezone }, config.jwtSecret, { expiresIn: '10m' });
    res.json({ url: authUrl(state) });
  })
);

const sessionSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  college: z.string().max(120).optional(),
  timezone: z.string().max(60).optional(),
});

/**
 * Lightweight sign-in: a student identifies themselves and gets a token.
 * Deliberately passwordless for the MVP — the sensitive integration is Google
 * OAuth, which carries its own consent flow.
 */
authRouter.post(
  '/session',
  asyncRoute(async (req, res) => {
    const input = sessionSchema.parse(req.body);
    const user = await User.findOneAndUpdate(
      { email: input.email.toLowerCase() },
      {
        $set: { name: input.name, ...(input.college && { college: input.college }) },
        $setOnInsert: { timezone: input.timezone || 'Asia/Kolkata' },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ token: signToken(user), user: publicUser(user) });
  })
);

authRouter.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

const prefsSchema = z.object({
  timezone: z.string().optional(),
  college: z.string().optional(),
  preferences: z
    .object({
      studyWindows: z.array(z.object({ start: z.string(), end: z.string() })).optional(),
      classHours: z.object({ start: z.string(), end: z.string() }).optional(),
      defaultReminderLeadMinutes: z.number().int().min(0).max(10080).optional(),
    })
    .optional(),
});

authRouter.patch(
  '/me',
  requireUser,
  asyncRoute(async (req, res) => {
    const input = prefsSchema.parse(req.body);
    if (input.timezone) req.user.timezone = input.timezone;
    if (input.college !== undefined) req.user.college = input.college;
    if (input.preferences) {
      Object.assign(req.user.preferences, input.preferences);
    }
    await req.user.save();
    res.json({ user: publicUser(req.user) });
  })
);

export function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    college: user.college,
    timezone: user.timezone,
    preferences: user.preferences,
    googleConnected: Boolean(user.google?.refreshToken),
  };
}
