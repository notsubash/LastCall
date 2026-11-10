import { describe, expect, it } from 'vitest';
import { PROOF, ProofPage, summariseClaims } from './proof';

const file = {
  date: '2026-11-09',
  results: [
    { platform: 'Big Cartel', url: 'https://shop-a.bigcartel.com/product/tiki', expect: 'stale', got: 'stale', reason: 'sold out', tier: 2 },
    { platform: 'Big Cartel', url: 'https://shop-a.bigcartel.com/product/x', expect: 'stale', got: 'stale', reason: 'page moved', tier: 3 },
    { platform: 'YouTube', url: 'https://www.youtube.com/watch?v=a', expect: 'fresh', got: 'fresh', reason: 'video available', tier: 1 },
    { platform: 'YouTube', url: 'https://www.youtube.com/watch?v=b', expect: 'stale', got: 'fresh', reason: 'video available', tier: 1 },
  ],
};

describe('summariseClaims', () => {
  it('counts each platform’s live checks and right answers, names the kinds of case and how they were read', () => {
    const proof = summariseClaims(file);
    expect([proof.date, proof.checks, proof.right]).toEqual(['2026-11-09', 4, 3]);
    expect(proof.platforms).toEqual([
      { platform: 'Big Cartel', checks: 2, right: 2, cases: ['sold out', 'a moved page'], reads: ['data on the page', 'whether the page is there'] },
      { platform: 'YouTube', checks: 2, right: 1, cases: ['a live listing', 'video available'], reads: ['its own feed'] },
    ]);
    expect(proof.misses.map((m) => [m.platform, m.expect, m.got])).toEqual([['YouTube', 'stale', 'fresh']]);
  });
});

describe('ProofPage', () => {
  it('publishes the score, the method, each platform and every miss, and never a shop’s address', async () => {
    const html = String(await (<ProofPage proof={summariseClaims(file)} />).toString());
    expect(html).toContain('Checked against live pages');
    expect(html).toMatch(/It got <b>3 of 4<\/b> right/);
    expect(html).toContain('How it was checked');
    expect(html).toContain('Where it got it wrong');
    expect(html).toContain('YouTube, video available: expected stale, Lastcall said fresh.');
    expect(html).not.toMatch(/bigcartel\.com|youtube\.com\/watch/);
  });

  it('the published proof is the newest committed audit', () => {
    expect(PROOF).toBeDefined();
    expect(PROOF!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(PROOF!.platforms.length).toBeGreaterThan(10);
  });
});
