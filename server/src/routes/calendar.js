import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/User.js';
import { Task } from '../models/Task.js';
import { requireUser, asyncRoute, signToken } from '../middleware/auth.js';
import { authUrl, exchangeCode, fetchGoogleProfile, syncTaskToCalendar, disconnect } from '../services/calendarService.js';

export const calendarRouter = Router();

calendarRouter.get('/status', requireUser, (req, res) => {
  res.json({
    available: config.google.enabled,
    connected: Boolean(req.user.google?.refreshToken),
    connectedAt: req.user.google?.connectedAt || null,
  });
});

calendarRouter.get(
  '/connect',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!config.google.enabled) {
      return res.status(503).json({ error: 'Google Calendar is not configured on this server.' });
    }
    // The session token travels as OAuth state so the callback — which arrives
    // as a plain browser redirect without our Authorization header — still
    // knows which student consented.
    const state = jwt.sign({ sub: String(req.user._id) }, config.jwtSecret, { expiresIn: '10m' });
    res.json({ url: authUrl(state) });
  })
);

calendarRouter.get(
  '/callback',
  asyncRoute(async (req, res) => {
    const { code, state, error } = req.query;
    const redirect = (status) => res.redirect(`${config.clientOrigin}/?calendar=${status}`);

    if (error || !code || !state) return redirect('denied');

    let payload;
    try {
      payload = jwt.verify(String(state), config.jwtSecret);
    } catch {
      return redirect('expired');
    }

    const tokens = await exchangeCode(String(code));

    if (payload.mode === 'login') {
      const profile = await fetchGoogleProfile(tokens);
      if (!profile.email) return redirect('denied');

      const existing = await User.findOne({ email: profile.email });
      const refreshToken = tokens.refresh_token || existing?.google?.refreshToken || '';
      if (!refreshToken) return redirect('no_refresh_token');

      const user = await User.findOneAndUpdate(
        { email: profile.email },
        {
          $set: {
            name: existing?.name || profile.name,
            'google.refreshToken': refreshToken,
            'google.connectedAt': new Date(),
          },
          $setOnInsert: {
            timezone: payload.timezone || 'Asia/Kolkata',
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      const sessionToken = signToken(user);
      return res.redirect(`${config.clientOrigin}/?token=${encodeURIComponent(sessionToken)}&calendar=connected`);
    }

    if (!tokens.refresh_token) return redirect('no_refresh_token');

    await User.updateOne(
      { _id: payload.sub },
      { $set: { 'google.refreshToken': tokens.refresh_token, 'google.connectedAt': new Date() } }
    );
    return redirect('connected');
  })
);

calendarRouter.post(
  '/disconnect',
  requireUser,
  asyncRoute(async (req, res) => {
    await disconnect(req.user._id);
    res.json({ ok: true });
  })
);

/** Push everything scheduled and not yet mirrored into Google. */
calendarRouter.post(
  '/sync',
  requireUser,
  asyncRoute(async (req, res) => {
    if (!req.user.google?.refreshToken) {
      return res.status(400).json({ error: 'Connect Google Calendar first.' });
    }
    const tasks = await Task.find({
      user: req.user._id,
      status: { $in: ['pending', 'in_progress'] },
      $or: [{ startAt: { $ne: null } }, { dueAt: { $ne: null } }],
    }).limit(200);

    let synced = 0;
    const failures = [];
    for (const task of tasks) {
      try {
        if (await syncTaskToCalendar(req.user, task)) synced += 1;
      } catch (err) {
        failures.push({ task: task.title, error: err.message });
      }
    }
    res.json({ synced, failures });
  })
);
