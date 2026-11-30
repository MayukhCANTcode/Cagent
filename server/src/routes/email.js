import { Router } from 'express';
import { z } from 'zod';
import { requireUser, asyncRoute } from '../middleware/auth.js';
import { createGmailDraft } from '../services/calendarService.js';
import { generateJson } from '../ai/gemini.js';
import { config } from '../config.js';

export const emailRouter = Router();
emailRouter.use(requireUser);

const composeSchema = z.object({
  message: z.string().min(1).max(4000),
  to: z.string().max(320).optional().default(''),
});

const draftSchema = z.object({
  to: z.string().max(320).optional().default(''),
  subject: z.string().max(300).optional().default(''),
  body: z.string().min(1).max(10000),
});

const EMAIL_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    subject: { type: 'string' },
    body: { type: 'string' },
  },
  required: ['subject', 'body'],
};

emailRouter.post(
  '/compose',
  asyncRoute(async (req, res) => {
    const { message, to } = composeSchema.parse(req.body);
    let subject = 'Quick note';
    let body = message.trim();

    if (config.gemini.enabled) {
      try {
        const result = await generateJson({
          systemInstruction:
            'You turn a student\'s spoken or rough message into a clear, polite email draft. Keep it concise and natural. Sign off with the student\'s name.',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Student name: ${req.user.name || 'Student'}\nRecipient: ${to || 'unspecified'}\nMessage: ${message}`,
                },
              ],
            },
          ],
          schema: EMAIL_RESPONSE_SCHEMA,
        });
        if (result.data?.subject) subject = result.data.subject.trim();
        if (result.data?.body) body = result.data.body.trim();
      } catch {
        // Fall back to a clean plain draft when Gemini is unavailable.
        subject = message.trim().slice(0, 60).replace(/\s+\S*$/, '') || 'Quick note';
        body = `${message.trim()}\n\nThanks,\n${req.user.name || 'Student'}`;
      }
    } else {
      subject = message.trim().slice(0, 60).replace(/\s+\S*$/, '') || 'Quick note';
      body = `${message.trim()}\n\nThanks,\n${req.user.name || 'Student'}`;
    }

    res.json({ to, subject, body });
  })
);

emailRouter.post(
  '/draft',
  asyncRoute(async (req, res) => {
    const input = draftSchema.parse(req.body);
    try {
      const draft = await createGmailDraft(req.user, input);
      res.status(201).json({ ok: true, draftId: draft.id });
    } catch (err) {
      const msg = err.message || 'Could not create Gmail draft.';
      const needsReconnect = /insufficient|permission|scope|connect/i.test(msg);
      res.status(needsReconnect ? 403 : 502).json({
        error: needsReconnect
          ? 'Gmail permission is needed. In Settings, click Disconnect then Connect calendar to grant Gmail Drafts access (and enable Gmail API in Google Cloud Console).'
          : msg,
      });
    }
  })
);

