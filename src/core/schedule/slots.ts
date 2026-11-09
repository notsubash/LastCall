// Restore times (FR-F3, W3.4). Pure: a channel's posting schedule is wall time in its IANA zone, converted to UTC
// with that zone's DST rules through Intl, so there's no date library.

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
/** One day of a channel's Buffer posting schedule. `times` are "HH:MM" in the channel's zone. */
export type ScheduleDay = { day: Weekday; paused: boolean; times: string[] };

/** Non-negotiable 1: never restore to a time within 10 minutes of now. */
export const MIN_RESTORE_LEAD_MS = 10 * 60_000;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

type Zone = { offsetMin(instant: number): number; ymd(instant: number): [number, number, number] };

/** The zone's offset and local date at an instant, or undefined for a zone this runtime doesn't know. */
function zone(timeZone: string): Zone | undefined {
  let offsets: Intl.DateTimeFormat;
  let dates: Intl.DateTimeFormat;
  try {
    offsets = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
    dates = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return undefined;
  }
  return {
    offsetMin(instant) {
      const name = offsets.formatToParts(instant).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
      const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
      return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
    },
    ymd(instant) {
      const [y, mo, d] = dates.format(instant).split('-').map(Number);
      return [y!, mo!, d!];
    },
  };
}

/**
 * The UTC instant of a local wall time. A time that occurs twice (DST end) gives the earlier instant; one that
 * doesn't exist (DST start) gives undefined.
 */
function localToUtc(z: Zone, y: number, mo: number, d: number, hh: number, mm: number): number | undefined {
  const wall = Date.UTC(y, mo - 1, d, hh, mm);
  const offsets = new Set([z.offsetMin(wall - DAY_MS), z.offsetMin(wall), z.offsetMin(wall + DAY_MS)]);
  const matches = [...offsets].map((o) => wall - o * MINUTE_MS).filter((utc) => utc + z.offsetMin(utc) * MINUTE_MS === wall);
  return matches.length === 0 ? undefined : Math.min(...matches);
}

/** Whether this runtime knows the IANA zone. */
export const isKnownTimeZone = (timeZone: string): boolean => zone(timeZone) !== undefined;

/**
 * The first posting-schedule slot at or after `notBefore` whose minute is free, within `horizonDays` local days.
 * Paused days are skipped. Null when there's none, or the zone is unknown.
 */
export function nextFreeSlot(
  schedule: ScheduleDay[],
  timeZone: string,
  occupied: Date[],
  notBefore: Date,
  horizonDays = 14,
): Date | null {
  const z = zone(timeZone);
  if (!z) return null;
  const taken = new Set(occupied.map((t) => Math.floor(t.getTime() / MINUTE_MS)));
  const [y, mo, d] = z.ymd(notBefore.getTime());
  for (let i = 0; i < horizonDays; i++) {
    const date = new Date(Date.UTC(y, mo - 1, d + i));
    const today = schedule.find((s) => s.day === WEEKDAYS[date.getUTCDay()]);
    if (!today || today.paused) continue;
    for (const minutes of minutesOf(today.times)) {
      const utc = localToUtc(z, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), Math.floor(minutes / 60), minutes % 60);
      if (utc === undefined || utc < notBefore.getTime() || taken.has(Math.floor(utc / MINUTE_MS))) continue;
      return new Date(utc);
    }
  }
  return null;
}

/** "HH:MM" times as minutes after midnight, earliest first; malformed times are dropped. */
function minutesOf(times: string[]): number[] {
  return times
    .map((t) => /^(\d{2}):(\d{2})$/.exec(t))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]) * 60 + Number(m[2]))
    .sort((a, b) => a - b);
}

/** One local day of a channel's posting schedule: its date ("YYYY-MM-DD"), whether it's paused, and its slots. */
export type ScheduleDate = { date: string; paused: boolean; slots: Date[] };

/**
 * The schedule's days from `from`'s local date, for `days` days, in the channel's zone. A paused day keeps its slots
 * so they can be shown as paused. Slots before `from` are left out. Empty when the zone is unknown.
 */
export function scheduleDates(schedule: ScheduleDay[], timeZone: string, from: Date, days: number): ScheduleDate[] {
  const z = zone(timeZone);
  if (!z) return [];
  const [y, mo, d] = z.ymd(from.getTime());
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.UTC(y, mo - 1, d + i));
    const today = schedule.find((s) => s.day === WEEKDAYS[date.getUTCDay()]);
    const slots = minutesOf(today?.times ?? [])
      .map((m) => localToUtc(z, date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), Math.floor(m / 60), m % 60))
      .filter((utc): utc is number => utc !== undefined && utc >= from.getTime())
      .map((utc) => new Date(utc));
    return { date: date.toISOString().slice(0, 10), paused: today?.paused ?? false, slots };
  });
}

/** The original time if it's at least 10 minutes away, else the next free slot after that, else null. */
export function restoreTime(input: {
  originalDueAt: Date;
  schedule: ScheduleDay[];
  timeZone: string;
  occupied: Date[];
  now: Date;
}): { at: Date; kind: 'original' | 'slot' } | null {
  const earliest = new Date(input.now.getTime() + MIN_RESTORE_LEAD_MS);
  if (input.originalDueAt >= earliest) return { at: input.originalDueAt, kind: 'original' };
  const slot = nextFreeSlot(input.schedule, input.timeZone, input.occupied, earliest);
  return slot && { at: slot, kind: 'slot' };
}
