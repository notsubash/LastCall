import { describe, expect, it } from 'vitest';
import { budgetState, parseRateLimit, syncIntervalFor, type Window } from './budget';

const HOUR = 3_600_000;
type Interval = { scheduledEveryMs: number | null; appOpenAllowed: boolean };
const BASE: Interval = { scheduledEveryMs: 3 * HOUR, appOpenAllowed: true };
const WIDENED: Interval = { scheduledEveryMs: 6 * HOUR, appOpenAllowed: true };
const PAUSED: Interval = { scheduledEveryMs: null, appOpenAllowed: false };

const WINDOWS: Window[] = ['m15', 'h24', 'd30'];
const ZERO = { m15: 0, h24: 0, d30: 0 };
const LIMIT_FOR_ZERO_USERS: Record<Window, number> = { m15: 100, h24: 500, d30: 15000 };

const RATELIMIT = '"110-in-15min"; r=96; t=139, "525-in-1day"; r=511; t=85639, "15100-in-30days"; r=15086; t=2591239';
const POLICY =
  '"110-in-15min"; q=110; w=900; pk=:abc=:, "525-in-1day"; q=525; w=86400; pk=:def=:, "15100-in-30days"; q=15100; w=2592000; pk=:ghi=:';

const OBSERVED = {
  m15: { remaining: 96, quota: 110, resetSec: 139 },
  h24: { remaining: 511, quota: 525, resetSec: 85639 },
  d30: { remaining: 15086, quota: 15100, resetSec: 2591239 },
};

/** Ratio → expected interval. Exact boundaries: 0.70 is base, 0.90 is widened. */
const THRESHOLDS: Array<[number, Interval]> = [
  [0.7, BASE],
  [0.71, WIDENED],
  [0.9, WIDENED],
  [0.91, PAUSED],
];

describe('parseRateLimit', () => {
  it('reads the observed headers into one entry per window, keyed by the policy window', () => {
    expect(parseRateLimit(RATELIMIT, POLICY)).toEqual(OBSERVED);
  });

  it.each([
    ['null', null, null],
    ['empty', '', ''],
    ['garbage', 'garbage', 'garbage'],
    ['no policy', RATELIMIT, null],
    ['no RateLimit', null, POLICY],
    ['garbage policy', RATELIMIT, 'garbage'],
  ] as Array<[string, string | null, string | null]>)('returns no windows for %s', (_label, ratelimit, policy) => {
    expect(parseRateLimit(ratelimit, policy)).toEqual({});
  });

  it.each([
    ['an unknown window length', RATELIMIT, POLICY.replace('w=900', 'w=60'), 'm15'],
    ['a missing t', RATELIMIT.replace('; t=139', ''), POLICY, 'm15'],
    ['a missing r', RATELIMIT.replace('r=96; ', ''), POLICY, 'm15'],
    ['a non-numeric r', RATELIMIT.replace('r=96', 'r=ninety'), POLICY, 'm15'],
    ['a missing q', RATELIMIT, POLICY.replace('q=110; ', ''), 'm15'],
    ['a zero quota', RATELIMIT, POLICY.replace('q=110', 'q=0'), 'm15'],
    ['remaining above quota', RATELIMIT.replace('r=96', 'r=500'), POLICY, 'm15'],
  ] as Array<[string, string, string, Window]>)('omits only the window with %s', (_label, ratelimit, policy, omitted) => {
    const parsed = parseRateLimit(ratelimit, policy);
    expect(parsed[omitted]).toBeUndefined();
    expect(parsed).toEqual({ h24: OBSERVED.h24, d30: OBSERVED.d30 });
  });
});

describe.each(WINDOWS)('thresholds for %s', (w) => {
  const limit = LIMIT_FOR_ZERO_USERS[w];

  it.each(THRESHOLDS)('from the ledger at ratio %s', (ratio, expected) => {
    const state = budgetState({ ledger: { ...ZERO, [w]: Math.round(ratio * limit) }, header: {}, users: 0 });
    expect(state[w].ratio).toBe(ratio);
    expect(syncIntervalFor(state)).toEqual(expected);
  });

  it.each(THRESHOLDS)('from the header at ratio %s', (ratio, expected) => {
    const remaining = limit - Math.round(ratio * limit);
    const header = { [w]: { remaining, quota: limit, resetSec: 60 } };
    const state = budgetState({ ledger: ZERO, header, users: 0 });
    expect(state[w].ratio).toBe(ratio);
    expect(syncIntervalFor(state)).toEqual(expected);
  });
});

describe('syncIntervalFor', () => {
  it('the most loaded window decides the interval', () => {
    const state = budgetState({ ledger: { m15: 10, h24: 0, d30: 14000 }, header: {}, users: 0 });
    expect(syncIntervalFor(state)).toEqual(PAUSED);
  });
});

describe('budgetState: the more conservative source wins', () => {
  it('uses the header when it is more conservative than the ledger', () => {
    const header = { m15: { remaining: 20, quota: 110, resetSec: 100 } };
    const state = budgetState({ ledger: { ...ZERO, m15: 10 }, header, users: 1 });
    expect(state.m15).toEqual({ used: 90, limit: 110, ratio: 90 / 110 });
  });

  it('uses the ledger when it is more conservative than the header', () => {
    const header = { m15: { remaining: 100, quota: 110, resetSec: 100 } };
    const state = budgetState({ ledger: { ...ZERO, m15: 10 }, header, users: 1 });
    expect(state.m15).toEqual({ used: 10, limit: 110, ratio: 10 / 110 });
  });

  it('uses the ledger alone when a window has no header entry', () => {
    const header = { m15: { remaining: 20, quota: 110, resetSec: 100 } };
    const state = budgetState({ ledger: { ...ZERO, h24: 300 }, header, users: 1 });
    expect(state.h24).toEqual({ used: 300, limit: 525, ratio: 300 / 525 });
  });

  it('on a tie, reports the ledger counts', () => {
    // Both sources give 2/11, but the header's own quota (220) differs from the ledger's limit (110).
    const header = { m15: { remaining: 180, quota: 220, resetSec: 100 } };
    const state = budgetState({ ledger: { ...ZERO, m15: 20 }, header, users: 1 });
    expect(state.m15).toEqual({ used: 20, limit: 110, ratio: 20 / 110 });
  });
});

describe('budgetState: limits by user count', () => {
  const LIMIT_CASES: Array<[number, Record<Window, number>]> = [
    [0, { m15: 100, h24: 500, d30: 15000 }],
    [1, { m15: 110, h24: 525, d30: 15100 }],
    [2000, { m15: 20100, h24: 50500, d30: 115000 }],
  ];

  it.each(LIMIT_CASES)('for %i users', (users, limits) => {
    const state = budgetState({ ledger: ZERO, header: {}, users });
    expect({ m15: state.m15.limit, h24: state.h24.limit, d30: state.d30.limit }).toEqual(limits);
  });
});
