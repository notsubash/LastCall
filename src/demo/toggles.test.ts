import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { copyCode, createToggleLimiter, demoPath, demoState, isDemoItem, resetDemo, setDemoState } from './toggles';

const NOW = new Date('2026-11-07T12:00:00Z');
const state = (db: Database, id: string) => (db.prepare('SELECT state FROM demo_items WHERE id = ?').get(id) as { state: string }).state;

describe('demo toggles', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('setDemoState changes a known item to one of its states and reports the change', () => {
    expect(setDemoState(db, 'lastcall-live', 'cancelled', NOW)).toBe(true);
    expect(state(db, 'lastcall-live')).toBe('cancelled');
    expect(setDemoState(db, 'lastcall-live', 'cancelled', NOW)).toBe(false);
  });

  it.each([
    { id: 'lastcall-tee', to: 'closed' },
    { id: 'barista', to: 'sold_out' },
    { id: 'sold-out-tee', to: 'in_stock' },
    { id: 'no-such-item', to: 'in_stock' },
  ])('setDemoState refuses $id → $to and changes nothing', ({ id, to }) => {
    const before = db.prepare('SELECT * FROM demo_items ORDER BY id').all();
    expect(() => setDemoState(db, id, to, NOW)).toThrow();
    expect(db.prepare('SELECT * FROM demo_items ORDER BY id').all()).toEqual(before);
  });

  it('resetDemo returns every changed item to its default and names only those', () => {
    setDemoState(db, 'lastcall-tee', 'sold_out', NOW);
    setDemoState(db, 'lastcall-cap', 'deleted', NOW);

    expect(resetDemo(db, NOW).sort()).toEqual(['lastcall-cap', 'lastcall-tee']);
    expect(state(db, 'lastcall-tee')).toBe('in_stock');
    expect(state(db, 'lastcall-cap')).toBe('live');
    expect(resetDemo(db, NOW)).toEqual([]);
  });

  it('the limiter allows 10 toggles a minute per IP, then refuses until the minute has passed', () => {
    let clock = NOW.getTime();
    const allow = createToggleLimiter(() => new Date(clock));

    for (let i = 0; i < 10; i++) expect(allow('203.0.113.1')).toBe(true);
    expect(allow('203.0.113.1')).toBe(false);
    expect(allow('203.0.113.2')).toBe(true);

    clock += 60_000;
    expect(allow('203.0.113.1')).toBe(true);
  });
});

describe('personal copies of the demo items', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  const DAY = 86_400_000;
  const row = (id: string) => db.prepare('SELECT state FROM demo_items WHERE id = ?').get(id) as { state: string } | undefined;

  it('each user has one stable copy code, 6 letters or digits, different from other users', () => {
    const a = copyCode('secret', 7);
    expect(a).toMatch(/^[a-z0-9]{6}$/);
    expect(copyCode('secret', 7)).toBe(a);
    expect(copyCode('secret', 8)).not.toBe(a);
  });

  it('a copy lives at the item’s path with ~code; only the four toggleable items have copies', () => {
    expect(demoPath('lastcall-tee~k7f3q2')).toBe('/products/lastcall-tee~k7f3q2');
    expect(demoPath('barista~k7f3q2')).toBe('/jobs/barista~k7f3q2');
    expect(demoPath('lastcall-tee')).toBe('/products/lastcall-tee');
    expect(isDemoItem('lastcall-live~k7f3q2')).toBe(true);
    expect(isDemoItem('sold-out-tee~k7f3q2')).toBe(false);
    expect(isDemoItem('lastcall-tee~BAD!!')).toBe(false);
  });

  it('a copy starts at the item’s default, changes on its own, and never touches the shared item or another copy', () => {
    expect(demoState(db, 'lastcall-tee~aaaaaa')).toBe('in_stock');
    expect(setDemoState(db, 'lastcall-tee~aaaaaa', 'in_stock', NOW)).toBe(false);
    expect(row('lastcall-tee~aaaaaa'), 'no row for a copy still at its default').toBeUndefined();
    expect(setDemoState(db, 'lastcall-tee~aaaaaa', 'sold_out', NOW)).toBe(true);
    expect(demoState(db, 'lastcall-tee~aaaaaa')).toBe('sold_out');
    expect(demoState(db, 'lastcall-tee')).toBe('in_stock');
    expect(demoState(db, 'lastcall-tee~bbbbbb')).toBe('in_stock');
  });

  it('the hourly reset leaves a copy changed in the last day alone, and returns one idle for a day to its default', () => {
    setDemoState(db, 'lastcall-tee', 'sold_out', NOW);
    setDemoState(db, 'lastcall-tee~fresh1', 'sold_out', NOW);
    setDemoState(db, 'barista~idle01', 'closed', new Date(NOW.getTime() - DAY - 1));
    expect(resetDemo(db, NOW).sort()).toEqual(['barista~idle01', 'lastcall-tee']);
    expect(demoState(db, 'lastcall-tee~fresh1')).toBe('sold_out');
    expect(demoState(db, 'barista~idle01')).toBe('open');
  });
});
