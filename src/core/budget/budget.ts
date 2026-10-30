/** Buffer's budget windows, named by length: 15 minutes, 24 hours, 30 days. */
export type Window = 'm15' | 'h24' | 'd30';

export const WINDOW_SECONDS: Record<Window, number> = { m15: 900, h24: 86_400, d30: 2_592_000 };
const WINDOWS = Object.keys(WINDOW_SECONDS) as Window[];

/** Requests Lastcall may send in a window, as a function of the connected user count. */
const LIMIT: Record<Window, (users: number) => number> = {
  m15: (users) => 100 + 10 * users,
  h24: (users) => 500 + 25 * users,
  d30: (users) => 15000 + 100 * Math.min(users, 1000),
};

const HOUR_MS = 3_600_000;
/** ADR-0007: scheduled sync every 3 hours, 6 hours above 70%, paused above 90%. */
const BASE_EVERY_MS = 3 * HOUR_MS;
const WIDENED_EVERY_MS = 6 * HOUR_MS;

type WindowHeader = { remaining: number; quota: number; resetSec: number };
type Budget = Record<Window, { used: number; limit: number; ratio: number }>;

type Item = { name: string; params: Map<string, string> };

/** Parses `"<name>"; key=value; ...` items separated by commas. Items without a quoted name are skipped. */
function parseItems(header: string | null): Item[] {
  if (!header) return [];
  const items: Item[] = [];
  for (const raw of header.split(',')) {
    const [nameField = '', ...fields] = raw.split(';').map((field) => field.trim());
    const name = /^"([^"]+)"$/.exec(nameField)?.[1];
    if (name === undefined) continue;
    const params = new Map<string, string>();
    for (const field of fields) {
      const eq = field.indexOf('=');
      if (eq > 0) params.set(field.slice(0, eq).trim(), field.slice(eq + 1).trim());
    }
    items.push({ name, params });
  }
  return items;
}

/** A non-negative whole number, or NaN. */
function wholeNumber(value: string | undefined): number {
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

/**
 * Reads Buffer's `RateLimit` and `RateLimit-Policy` headers. Each `RateLimit` item is matched to the
 * policy item with the same name and keyed by that policy's window. Anything malformed omits its window.
 */
export function parseRateLimit(
  ratelimit: string | null,
  policy: string | null,
): Partial<Record<Window, WindowHeader>> {
  const windowBySeconds = new Map<number, Window>(WINDOWS.map((w) => [WINDOW_SECONDS[w], w] as const));
  const policies = new Map<string, { quota: number; window: Window }>();
  for (const item of parseItems(policy)) {
    const quota = wholeNumber(item.params.get('q'));
    const window = windowBySeconds.get(wholeNumber(item.params.get('w')));
    if (window && quota > 0) policies.set(item.name, { quota, window });
  }

  const parsed: Partial<Record<Window, WindowHeader>> = {};
  for (const item of parseItems(ratelimit)) {
    const matched = policies.get(item.name);
    const remaining = wholeNumber(item.params.get('r'));
    const resetSec = wholeNumber(item.params.get('t'));
    if (!matched || Number.isNaN(remaining) || Number.isNaN(resetSec) || remaining > matched.quota) continue;
    parsed[matched.window] = { remaining, quota: matched.quota, resetSec };
  }
  return parsed;
}

/**
 * Per window, the more conservative of the ledger (our own count) and the header (Buffer's count) wins.
 * On a tie the ledger's counts are reported.
 */
export function budgetState(input: {
  ledger: Record<Window, number>;
  header: Partial<Record<Window, WindowHeader>>;
  users: number;
}): Budget {
  const state = {} as Budget;
  for (const w of WINDOWS) {
    const limit = LIMIT[w](input.users);
    const ledger = { used: input.ledger[w], limit, ratio: input.ledger[w] / limit };
    const header = input.header[w];
    if (!header) {
      state[w] = ledger;
      continue;
    }
    const used = header.quota - header.remaining;
    const fromHeader = { used, limit: header.quota, ratio: used / header.quota };
    state[w] = fromHeader.ratio > ledger.ratio ? fromHeader : ledger;
  }
  return state;
}

/** Sync cadence from the most loaded window. Holds and restores never consult this. */
export function syncIntervalFor(state: Budget): { scheduledEveryMs: number | null; appOpenAllowed: boolean } {
  const worst = Math.max(...WINDOWS.map((w) => state[w].ratio));
  if (worst <= 0.7) return { scheduledEveryMs: BASE_EVERY_MS, appOpenAllowed: true };
  if (worst <= 0.9) return { scheduledEveryMs: WIDENED_EVERY_MS, appOpenAllowed: true };
  return { scheduledEveryMs: null, appOpenAllowed: false };
}
