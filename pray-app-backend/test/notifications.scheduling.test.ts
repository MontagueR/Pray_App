import assert from 'node:assert/strict';
import test from 'node:test';
import { nextDigestScheduledAt } from '../src/modules/notifications/scheduling.js';

function hourMinuteInTimezone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit'
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '-1');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '-1');
  return { hour, minute };
}

function localDateTimeParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit'
  }).formatToParts(date);

  return {
    year: Number(parts.find((p) => p.type === 'year')?.value ?? '-1'),
    month: Number(parts.find((p) => p.type === 'month')?.value ?? '-1'),
    day: Number(parts.find((p) => p.type === 'day')?.value ?? '-1'),
    hour: Number(parts.find((p) => p.type === 'hour')?.value ?? '-1'),
    minute: Number(parts.find((p) => p.type === 'minute')?.value ?? '-1')
  };
}

test('nextDigestScheduledAt schedules target local time in timezone', () => {
  const now = Date.UTC(2026, 1, 10, 15, 0, 0); // 2026-02-10T15:00:00Z
  const scheduled = nextDigestScheduledAt('09:30', 'America/New_York', now);

  const hm = hourMinuteInTimezone(scheduled, 'America/New_York');
  assert.equal(hm.hour, 9);
  assert.equal(hm.minute, 30);
  assert.ok(scheduled.getTime() > now);
});

test('invalid timezone falls back to short delay', () => {
  const now = Date.UTC(2026, 1, 10, 15, 0, 0);
  const scheduled = nextDigestScheduledAt('09:30', 'Invalid/Timezone', now);
  const delta = scheduled.getTime() - now;

  assert.ok(delta >= 5 * 60 * 1000);
  assert.ok(delta <= 6 * 60 * 1000);
});

test('DST spring-forward gap still returns future valid time', () => {
  // Around US DST spring-forward day; 02:30 may not exist in some zones on that date.
  const now = Date.UTC(2026, 2, 8, 6, 0, 0); // March 8, 2026
  const scheduled = nextDigestScheduledAt('02:30', 'America/New_York', now);

  assert.ok(scheduled.getTime() > now);
  assert.ok(scheduled.getTime() - now <= 48 * 60 * 60 * 1000);
});

test('DST spring-forward missing local time resolves to next valid day/time', () => {
  const timezone = 'America/New_York';
  const now = Date.UTC(2026, 2, 8, 6, 55, 0); // 2026-03-08 01:55 local (before spring-forward)
  const scheduled = nextDigestScheduledAt('02:30', timezone, now);

  const nowLocal = localDateTimeParts(new Date(now), timezone);
  const scheduledLocal = localDateTimeParts(scheduled, timezone);

  assert.equal(scheduledLocal.hour, 2);
  assert.equal(scheduledLocal.minute, 30);
  assert.notEqual(`${scheduledLocal.year}-${scheduledLocal.month}-${scheduledLocal.day}`, `${nowLocal.year}-${nowLocal.month}-${nowLocal.day}`);
  assert.ok(scheduled.getTime() > now);
});

test('DST fall-back repeated local time picks the first upcoming instance', () => {
  const timezone = 'America/New_York';
  const now = Date.UTC(2026, 10, 1, 5, 10, 0); // 2026-11-01 01:10 local (before fall-back repeat)
  const scheduled = nextDigestScheduledAt('01:30', timezone, now);
  const deltaMs = scheduled.getTime() - now;

  const scheduledLocal = localDateTimeParts(scheduled, timezone);
  assert.equal(scheduledLocal.hour, 1);
  assert.equal(scheduledLocal.minute, 30);
  assert.ok(deltaMs >= 20 * 60 * 1000);
  assert.ok(deltaMs <= 31 * 60 * 1000);
});
