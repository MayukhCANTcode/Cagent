import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { resolveExpression, extractTime, nextWeekday } from './temporal.js';

// Fixed reference point: Wednesday, 3 December 2025, 14:30 IST.
const NOW = DateTime.fromISO('2025-12-03T14:30', { zone: 'Asia/Kolkata' });

const resolve = (phrase, opts) => {
  const result = resolveExpression(phrase, NOW, opts);
  return result ? result.dateTime.toFormat("yyyy-LL-dd'T'HH:mm") : null;
};

test('relative days', () => {
  assert.equal(resolve('today'), '2025-12-03T00:00');
  assert.equal(resolve('tomorrow'), '2025-12-04T00:00');
  assert.equal(resolve('day after tomorrow'), '2025-12-05T00:00');
  assert.equal(resolve('yesterday'), '2025-12-02T00:00');
});

test('"this Friday" is the coming Friday, "next Friday" is a week later', () => {
  assert.equal(resolve('this friday'), '2025-12-05T00:00');
  assert.equal(resolve('next friday'), '2025-12-12T00:00');
  assert.equal(resolve('on friday'), '2025-12-05T00:00');
});

test('a weekday that has already passed this week rolls forward', () => {
  // Monday 1 Dec is behind us; "monday" means 8 December.
  assert.equal(resolve('monday'), '2025-12-08T00:00');
  // Spoken on Wednesday, "wednesday" means next week, not today.
  assert.equal(resolve('wednesday'), '2025-12-10T00:00');
});

test('times are attached to the resolved day', () => {
  assert.equal(resolve('tomorrow at 10 am'), '2025-12-04T10:00');
  assert.equal(resolve('friday 4:30pm'), '2025-12-05T16:30');
  assert.equal(resolve('monday evening'), '2025-12-08T18:00');
});

test('deadlines fall back to the supplied default time', () => {
  assert.equal(
    resolve('this friday', { defaultTime: { hour: 23, minute: 59 } }),
    '2025-12-05T23:59'
  );
});

test('a bare time means today, or tomorrow once it has passed', () => {
  assert.equal(resolve('at 6 pm'), '2025-12-03T18:00');
  assert.equal(resolve('at 9 am'), '2025-12-04T09:00');
});

test('offsets', () => {
  assert.equal(resolve('in two weeks'), '2025-12-17T00:00');
  assert.equal(resolve('in 3 days'), '2025-12-06T00:00');
  assert.equal(resolve('in 2 hours'), '2025-12-03T16:30');
});

test('explicit dates, day-first for numeric forms', () => {
  assert.equal(resolve('14th december'), '2025-12-14T00:00');
  assert.equal(resolve('jan 5'), '2026-01-05T00:00'); // rolls into next year
  assert.equal(resolve('05/01'), '2026-01-05T00:00');
  assert.equal(resolve('2026-03-18'), '2026-03-18T00:00');
});

test('unparseable phrases return null rather than guessing', () => {
  assert.equal(resolve('sometime soon'), null);
  assert.equal(resolve(''), null);
  assert.equal(resolve(null), null);
});

test('clock parsing', () => {
  assert.deepEqual(extractTime('at 10 am'), { hour: 10, minute: 0 });
  assert.deepEqual(extractTime('at 10 pm'), { hour: 22, minute: 0 });
  assert.deepEqual(extractTime('12 am'), { hour: 0, minute: 0 });
  assert.deepEqual(extractTime('12 pm'), { hour: 12, minute: 0 });
  assert.deepEqual(extractTime('16:45'), { hour: 16, minute: 45 });
  assert.deepEqual(extractTime('5 oclock'), { hour: 17, minute: 0 });
  assert.equal(extractTime('no time here'), null);
});

test('nextWeekday honours includeToday', () => {
  assert.equal(nextWeekday(NOW, 3, true).toISODate(), '2025-12-03');
  assert.equal(nextWeekday(NOW, 3, false).toISODate(), '2025-12-10');
});
