import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { createToggleLimiter, resetDemo, setDemoState } from './toggles';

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
