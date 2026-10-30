import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { latestVerdict, saveCheck } from './checks';

const NOW = new Date('2026-10-30T12:00:00.000Z');

describe('verdict storage', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  afterEach(() => db.close());

  it('round-trips a Checking verdict with its confirmation time, conflicts and notice, and cites its evidence', () => {
    const evidence = [
      { tier: 3 as const, source: 'http', says: 'gone' as const, reason: 'page gone' as const, detail: 'HTTP 404', rawExcerpt: '', fetchedAt: NOW },
    ];
    saveCheck(db, 'https://s.test/p', evidence, {
      verdict: 'checking',
      reason: 'page gone',
      tierUsed: 3,
      conflicts: ['page-hints: sold out'],
      notice: 'event postponed',
      needsConfirmation: NOW,
    }, NOW);

    expect(latestVerdict(db, 'https://s.test/p')).toEqual({
      verdict: 'checking',
      reason: 'page gone',
      tierUsed: 3,
      conflicts: ['page-hints: sold out'],
      notice: 'event postponed',
      needsConfirmation: NOW,
      decidedAt: NOW,
    });
    const { evidence_ids } = db.prepare('SELECT evidence_ids FROM verdicts').get() as { evidence_ids: string };
    expect(JSON.parse(evidence_ids)).toHaveLength(1);
  });

  it('verdicts has the v1 columns', () => {
    const columns = (db.prepare('PRAGMA table_info(verdicts)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(expect.arrayContaining(['conflicts', 'notice', 'needs_confirmation', 'evidence_ids', 'decided_at']));
  });
});
