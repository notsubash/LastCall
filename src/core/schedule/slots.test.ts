import { describe, expect, it } from 'vitest';
import { MIN_RESTORE_LEAD_MS, nextFreeSlot, restoreTime, scheduleDates, type ScheduleDay, type Weekday } from './slots';

const DAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const every = (...times: string[]): ScheduleDay[] => DAYS.map((day) => ({ day, paused: false, times }));
const only = (day: Weekday, ...times: string[]): ScheduleDay[] => [{ day, paused: false, times }];
const at = (iso: string) => new Date(iso);

describe('nextFreeSlot (P3-03)', () => {
  it.each([
    ['DST end, repeated hour → earlier instant', 'America/New_York', only('sun', '01:30'), '2026-11-01T00:00Z', [], '2026-11-01T05:30:00.000Z'],
    ['DST end, after the change', 'America/New_York', only('sun', '09:00'), '2026-11-01T00:00Z', [], '2026-11-01T14:00:00.000Z'],
    ['before DST end', 'America/New_York', only('sat', '09:00'), '2026-10-31T00:00Z', [], '2026-10-31T13:00:00.000Z'],
    ['London', 'Europe/London', only('mon', '09:00'), '2026-11-01T12:00Z', [], '2026-11-02T09:00:00.000Z'],
    ['London DST start gap is skipped', 'Europe/London', only('sun', '01:30'), '2027-03-27T12:00Z', [], '2027-04-04T00:30:00.000Z'],
    ['Sydney (AEDT)', 'Australia/Sydney', only('mon', '09:00'), '2026-11-01T00:00Z', [], '2026-11-01T22:00:00.000Z'],
    ['Kolkata +5:30', 'Asia/Kolkata', every('09:00'), '2026-11-02T04:00Z', [], '2026-11-03T03:30:00.000Z'],
    [
      'paused day',
      'UTC',
      [
        { day: 'mon', paused: true, times: ['09:00'] },
        { day: 'tue', paused: false, times: ['09:00'] },
      ] as ScheduleDay[],
      '2026-11-02T00:00Z',
      [],
      '2026-11-03T09:00:00.000Z',
    ],
    ['occupied minute', 'UTC', every('09:00', '12:00'), '2026-11-02T00:00Z', ['2026-11-02T09:00:30Z'], '2026-11-02T12:00:00.000Z'],
    ['same minute as notBefore', 'UTC', every('09:00'), '2026-11-02T09:00Z', [], '2026-11-02T09:00:00.000Z'],
    ['times out of order', 'UTC', every('18:00', '07:00'), '2026-11-02T06:00Z', [], '2026-11-02T07:00:00.000Z'],
  ])('%s', (_name, tz, schedule, notBefore, occupied, expected) => {
    const slot = nextFreeSlot(schedule, tz, occupied.map(at), at(notBefore));
    expect(slot?.toISOString()).toBe(expected);
  });

  it.each([
    ['no slot in 14 days', 'UTC', DAYS.map((day) => ({ day, paused: true, times: ['09:00'] }))],
    ['empty schedule', 'UTC', []],
    ['unknown zone', 'Mars/Olympus', every('09:00')],
  ])('%s → null', (_name, tz, schedule) => {
    expect(nextFreeSlot(schedule as ScheduleDay[], tz, [], at('2026-11-02T00:00Z'))).toBeNull();
  });

  it('looks no further than the horizon', () => {
    expect(nextFreeSlot(only('mon', '09:00'), 'UTC', [], at('2026-11-03T00:00Z'), 3)).toBeNull();
  });
});

describe('restoreTime (P3-02)', () => {
  const now = at('2026-11-02T08:00Z');
  const base = { schedule: every('12:00'), timeZone: 'UTC', occupied: [], now };

  it('keeps the original time 11 minutes ahead', () => {
    const originalDueAt = new Date(now.getTime() + 11 * 60_000);
    expect(restoreTime({ ...base, originalDueAt })).toEqual({ at: originalDueAt, kind: 'original' });
  });

  it('keeps the original time exactly 10 minutes ahead, the guard’s own boundary (never earlier)', () => {
    const originalDueAt = new Date(now.getTime() + MIN_RESTORE_LEAD_MS);
    expect(restoreTime({ ...base, originalDueAt })).toEqual({ at: originalDueAt, kind: 'original' });
    const justInside = new Date(now.getTime() + MIN_RESTORE_LEAD_MS - 1);
    expect(restoreTime({ ...base, originalDueAt: justInside })).toEqual({ at: at('2026-11-02T12:00Z'), kind: 'slot' });
  });

  it('uses the next slot when the original is 9 minutes ahead', () => {
    const originalDueAt = new Date(now.getTime() + 9 * 60_000);
    expect(restoreTime({ ...base, originalDueAt })).toEqual({ at: at('2026-11-02T12:00Z'), kind: 'slot' });
  });

  it('uses the next slot when the original has passed', () => {
    expect(restoreTime({ ...base, originalDueAt: at('2026-11-01T12:00Z') })).toEqual({ at: at('2026-11-02T12:00Z'), kind: 'slot' });
  });

  it('is null when the original has passed and there is no slot', () => {
    expect(restoreTime({ ...base, schedule: [], originalDueAt: at('2026-11-01T12:00Z') })).toBeNull();
  });

  // A seeded PRNG keeps the property test free of dependencies and reproducible.
  function mulberry32(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('never returns a time before now + 10 minutes (seed 20261031, 2,000 cases)', () => {
    const rand = mulberry32(20261031);
    const int = (n: number) => Math.floor(rand() * n);
    const zones = ['America/New_York', 'Europe/London', 'Australia/Sydney', 'Asia/Kolkata', 'UTC', 'Pacific/Chatham'];
    const start = Date.parse('2026-01-01T00:00Z');
    const span = Date.parse('2028-01-01T00:00Z') - start;
    for (let i = 0; i < 2000; i++) {
      const now = new Date(start + int(span));
      const timeZone = zones[int(zones.length)]!;
      const schedule: ScheduleDay[] = DAYS.filter(() => rand() < 0.6).map((day) => ({
        day,
        paused: rand() < 0.2,
        times: Array.from({ length: int(5) }, () => `${String(int(24)).padStart(2, '0')}:${String(int(60)).padStart(2, '0')}`),
      }));
      const occupied = Array.from({ length: int(10) }, () => new Date(now.getTime() + int(7 * 86_400_000)));
      const originalDueAt = new Date(now.getTime() + (rand() * 6 - 3) * 86_400_000);
      const result = restoreTime({ originalDueAt, schedule, timeZone, occupied, now });
      const where = `case ${i}: ${JSON.stringify({ now, timeZone, schedule, originalDueAt })}`;
      if (result === null) continue;
      expect(result.at.getTime(), where).toBeGreaterThanOrEqual(now.getTime() + MIN_RESTORE_LEAD_MS);
      if (result.kind === 'original') expect(result.at.getTime(), where).toBe(originalDueAt.getTime());
    }
  });
});

describe('scheduleDates', () => {
  it('lists each local day with its slots in UTC, from the first slot not yet passed', () => {
    const days = scheduleDates(every('09:00', '17:00'), 'Europe/London', at('2026-11-02T12:00Z'), 2);

    expect(days.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-03']);
    expect(days[0]!.slots.map((s) => s.toISOString())).toEqual(['2026-11-02T17:00:00.000Z']);
    expect(days[1]!.slots.map((s) => s.toISOString())).toEqual(['2026-11-03T09:00:00.000Z', '2026-11-03T17:00:00.000Z']);
  });

  it('keeps a paused day and its slots, marked paused, and has no slots on a day without a schedule', () => {
    const days = scheduleDates([{ day: 'mon', paused: true, times: ['10:00'] }], 'UTC', at('2026-11-01T00:00Z'), 2);

    expect(days).toEqual([
      { date: '2026-11-01', paused: false, slots: [] },
      { date: '2026-11-02', paused: true, slots: [at('2026-11-02T10:00Z')] },
    ]);
  });

  it('is empty for a zone this runtime does not know', () => {
    expect(scheduleDates(every('09:00'), 'Mars/Olympus', at('2026-11-01T00:00Z'), 7)).toEqual([]);
  });
});
