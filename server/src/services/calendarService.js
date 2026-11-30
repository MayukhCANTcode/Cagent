import { google } from 'googleapis';
import { DateTime } from 'luxon';
import { config } from '../config.js';
import { User } from '../models/User.js';

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export function oauthClient() {
  return new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri
  );
}

export function authUrl(state) {
  return oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
}

export async function exchangeCode(code) {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  return tokens;
}

export async function fetchGoogleProfile(tokens) {
  const client = oauthClient();
  client.setCredentials(tokens);
  const oauth2 = google.oauth2({ version: 'v2', auth: client });
  const { data } = await oauth2.userinfo.get();
  return {
    email: data.email?.toLowerCase(),
    name: data.name || data.given_name || data.email?.split('@')[0] || 'Student',
  };
}

async function calendarFor(user) {
  if (!config.google.enabled || !user.google?.refreshToken) return null;
  const client = oauthClient();
  client.setCredentials({ refresh_token: user.google.refreshToken });
  return google.calendar({ version: 'v3', auth: client });
}

/** Map a task onto a Google Calendar event body. */
function toEventBody(task, timezone) {
  const anchor = task.startAt || task.dueAt;
  if (!anchor) return null;

  const descriptionLines = [
    task.notes,
    task.course ? `Course: ${task.course}` : null,
    `Category: ${task.category}`,
    'Created by Cagent',
  ].filter(Boolean);

  if (task.kind === 'deadline' || !task.startAt) {
    // Deadlines are a moment, not a meeting: a 30-minute marker reads better
    // in a week view than an all-day banner nobody scrolls to.
    const end = new Date(anchor.getTime() + 30 * 60000);
    return {
      summary: `⏳ ${task.title}`,
      description: descriptionLines.join('\n'),
      start: { dateTime: anchor.toISOString(), timeZone: timezone },
      end: { dateTime: end.toISOString(), timeZone: timezone },
      reminders: {
        useDefault: false,
        overrides: (task.reminders || [])
          .slice(0, 5)
          .map((r) => ({
            method: 'popup',
            minutes: Math.max(0, Math.round((anchor.getTime() - r.at.getTime()) / 60000)),
          }))
          .filter((r) => r.minutes > 0 && r.minutes <= 40320),
      },
    };
  }

  if (task.allDay) {
    const startDay = DateTime.fromJSDate(anchor, { zone: timezone }).toISODate();
    const endDay = DateTime.fromJSDate(anchor, { zone: timezone }).plus({ days: 1 }).toISODate();
    return {
      summary: task.title,
      location: task.location || undefined,
      description: descriptionLines.join('\n'),
      start: { date: startDay },
      end: { date: endDay },
    };
  }

  const end = task.endAt || new Date(anchor.getTime() + (task.estimatedMinutes || 60) * 60000);
  return {
    summary: task.title,
    location: task.location || undefined,
    description: descriptionLines.join('\n'),
    start: { dateTime: anchor.toISOString(), timeZone: timezone },
    end: { dateTime: end.toISOString(), timeZone: timezone },
  };
}

/** Create or update the Google event mirroring a task. Safe to call always. */
export async function syncTaskToCalendar(user, task) {
  const calendar = await calendarFor(user);
  if (!calendar) return null;

  const body = toEventBody(task, user.timezone);
  if (!body) return null;

  const calendarId = user.google.calendarId || 'primary';

  if (task.googleEventId) {
    try {
      const res = await calendar.events.update({
        calendarId,
        eventId: task.googleEventId,
        requestBody: body,
      });
      return res.data;
    } catch (err) {
      // The student may have deleted the event in Google; recreate it.
      if (err.code !== 404 && err.code !== 410) throw err;
      task.googleEventId = '';
    }
  }

  const res = await calendar.events.insert({ calendarId, requestBody: body });
  task.googleEventId = res.data.id;
  await task.save();
  return res.data;
}

export async function removeFromCalendar(user, task) {
  const calendar = await calendarFor(user);
  if (!calendar || !task.googleEventId) return;
  await calendar.events.delete({
    calendarId: user.google.calendarId || 'primary',
    eventId: task.googleEventId,
  });
  task.googleEventId = '';
  await task.save();
}

export async function disconnect(userId) {
  await User.updateOne({ _id: userId }, { $set: { 'google.refreshToken': '', 'google.connectedAt': null } });
}

/** Create a draft in the student's Gmail account using the existing OAuth token. */
export async function createGmailDraft(user, { to, subject, body }) {
  if (!config.google.enabled || !user.google?.refreshToken) {
    throw new Error('Connect your Google account in Settings first.');
  }
  const client = oauthClient();
  client.setCredentials({ refresh_token: user.google.refreshToken });
  const gmail = google.gmail({ version: 'v1', auth: client });

  const lines = [
    to ? `To: ${to}` : null,
    `Subject: ${subject || '(No subject)'}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body || '',
  ].filter((l) => l !== null);

  const raw = Buffer.from(lines.join('\r\n'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await gmail.users.drafts.create({
    userId: 'me',
    requestBody: { message: { raw } },
  });
  return res.data;
}
