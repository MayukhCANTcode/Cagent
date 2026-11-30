import { z } from 'zod';
import { TASK_CATEGORIES } from '../models/Task.js';

export const INTENTS = [
  'create', // add one or more tasks / events / deadlines
  'complete', // mark existing work done
  'update', // reschedule or edit existing work
  'cancel', // drop an item
  'query', // "what's due today", "when is my interview"
  'plan_study', // build a revision schedule around exams
  'email_draft', // compose an email draft
  'smalltalk', // greeting / thanks / chit-chat
  'unclear', // not enough signal to act
];

const OP_TYPES = ['create', 'complete', 'update', 'cancel', 'plan_study'];

/**
 * Schema handed to Gemini as `responseSchema` (OpenAPI 3 subset).
 * Every field is listed in `required` — a model that must emit a key will emit
 * an explicit null rather than silently dropping it, which makes downstream
 * validation total instead of guessy.
 */
export const PLAN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    intent: { type: 'string', enum: INTENTS },
    confidence: { type: 'number', description: '0..1 confidence in this whole reading' },
    reply: {
      type: 'string',
      description: 'One short sentence spoken back to the student. No emoji, no filler.',
    },
    clarification: {
      type: 'string',
      nullable: true,
      description:
        'A single question to ask when the utterance is too ambiguous to act on. Null when confident.',
    },
    operations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: OP_TYPES },
          targetRef: {
            type: 'integer',
            nullable: true,
            description:
              'For complete/update/cancel: the [n] number of the existing item from OPEN ITEMS. Null when creating.',
          },
          title: { type: 'string', nullable: true, description: 'Short imperative title, no date words inside.' },
          notes: { type: 'string', nullable: true },
          category: { type: 'string', nullable: true, enum: TASK_CATEGORIES },
          course: { type: 'string', nullable: true, description: 'Subject code or name, e.g. DBMS, Operating Systems.' },
          kind: {
            type: 'string',
            nullable: true,
            enum: ['deadline', 'event', 'todo'],
            description:
              'deadline = something due by a time; event = something happening at a time; todo = no fixed time.',
          },
          dateExpression: {
            type: 'string',
            nullable: true,
            description:
              'VERBATIM date/time words copied from the student, e.g. "this Friday", "tomorrow at 10 am". Never paraphrase or compute.',
          },
          dateTime: {
            type: 'string',
            nullable: true,
            description: 'Your reading of dateExpression as local ISO 8601, e.g. 2026-11-30T10:00.',
          },
          endDateTime: { type: 'string', nullable: true },
          allDay: { type: 'boolean', nullable: true },
          location: { type: 'string', nullable: true },
          priority: { type: 'string', nullable: true, enum: ['low', 'medium', 'high', 'critical'] },
          estimatedMinutes: {
            type: 'integer',
            nullable: true,
            description: 'Realistic effort estimate for a student, in minutes.',
          },
          reminderLeadMinutes: {
            type: 'array',
            nullable: true,
            items: { type: 'integer' },
            description: 'Minutes before the moment to remind, e.g. [1440, 120].',
          },
          newStatus: {
            type: 'string',
            nullable: true,
            enum: ['pending', 'in_progress', 'done', 'cancelled'],
          },
        },
        required: ['op'],
      },
    },
    query: {
      type: 'object',
      nullable: true,
      description: 'Set only when intent is "query".',
      properties: {
        scope: {
          type: 'string',
          enum: ['today', 'tomorrow', 'this_week', 'next_week', 'overdue', 'all', 'range'],
        },
        from: { type: 'string', nullable: true },
        to: { type: 'string', nullable: true },
        category: { type: 'string', nullable: true, enum: TASK_CATEGORIES },
        course: { type: 'string', nullable: true },
      },
      required: ['scope'],
    },
    emailDraft: {
      type: 'object',
      nullable: true,
      description: 'Set only when intent is "email_draft".',
      properties: {
        to: { type: 'string', nullable: true },
        subject: { type: 'string', nullable: true },
        body: { type: 'string', nullable: true },
      },
    },
  },
  required: ['intent', 'confidence', 'reply', 'operations'],
};

/** Runtime validation of whatever actually comes back. */
export const planSchema = z.object({
  intent: z.enum(INTENTS).catch('unclear'),
  confidence: z.coerce.number().min(0).max(1).catch(0.5),
  reply: z.string().default(''),
  clarification: z.string().nullish(),
  operations: z
    .array(
      z.object({
        op: z.enum(OP_TYPES),
        targetRef: z.coerce.number().int().nullish(),
        title: z.string().nullish(),
        notes: z.string().nullish(),
        category: z.enum(TASK_CATEGORIES).nullish().catch(null),
        course: z.string().nullish(),
        kind: z.enum(['deadline', 'event', 'todo']).nullish().catch(null),
        dateExpression: z.string().nullish(),
        dateTime: z.string().nullish(),
        endDateTime: z.string().nullish(),
        allDay: z.boolean().nullish(),
        location: z.string().nullish(),
        priority: z.enum(['low', 'medium', 'high', 'critical']).nullish().catch(null),
        estimatedMinutes: z.coerce.number().int().min(0).max(10080).nullish().catch(null),
        reminderLeadMinutes: z.array(z.coerce.number().int().min(0)).nullish(),
        newStatus: z.enum(['pending', 'in_progress', 'done', 'cancelled']).nullish().catch(null),
      })
    )
    .default([]),
  query: z
    .object({
      scope: z
        .enum(['today', 'tomorrow', 'this_week', 'next_week', 'overdue', 'all', 'range'])
        .catch('today'),
      from: z.string().nullish(),
      to: z.string().nullish(),
      category: z.enum(TASK_CATEGORIES).nullish().catch(null),
      course: z.string().nullish(),
    })
    .nullish(),
  emailDraft: z
    .object({
      to: z.string().nullish(),
      subject: z.string().nullish(),
      body: z.string().nullish(),
    })
    .nullish(),
});
