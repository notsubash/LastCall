import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import type { Database } from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gatherEvidence } from '../checkers/gather';
import { decide, type Verdict } from '../core/verdict/decide';
import { openDb } from '../db/db';
import { createFetcher } from '../fetcher/fetcher';
import { HOODIE_SMALL_VARIANT_ID } from './catalogue';
import { createShopApp } from './shop';

// P2-11: every demo-shop state through the real fetcher (real HTTP to a local server), checkers and engine.
// The clock is fake: host spacing and the 5-minute cache advance it instead of waiting.

const MINUTE = 60_000;

describe('demo shop states end to end (P2-11)', () => {
  let db: Database;
  let server: ServerType;
  let base: string;
  let clock = new Date('2026-10-30T12:00:00Z');
  const now = () => clock;
  const fetchPage = createFetcher({
    fetch,
    now,
    sleep: async (ms) => {
      clock = new Date(clock.getTime() + ms);
    },
    userAgent: 'Lastcall/1.0 (+https://app.test/about-checker)',
    // The shop runs on loopback here; production refuses private addresses.
    allowPrivate: true,
  });
  const check = async (path: string, previous?: Verdict & { decidedAt: Date }) =>
    decide(await gatherEvidence({ fetchPage, now }, `${base}${path}`), previous, now());

  beforeAll(async () => {
    db = openDb(':memory:');
    const shop = createShopApp({ db, now, random: () => 0 });
    await new Promise<void>((resolve) => {
      server = serve({ fetch: shop.fetch, port: 0, hostname: '127.0.0.1' }, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  it('sold out → Stale, tier 1, sold out', async () => {
    expect(await check('/products/sold-out-tee')).toMatchObject({ verdict: 'stale', tierUsed: 1, reason: 'sold out' });
  });

  it('variant sold out → Stale only for the variant URL', async () => {
    expect(await check(`/products/two-tone-hoodie?variant=${HOODIE_SMALL_VARIANT_ID}`)).toMatchObject({ verdict: 'stale', tierUsed: 1 });
    expect(await check('/products/two-tone-hoodie')).toMatchObject({ verdict: 'fresh', tierUsed: 1 });
  });

  it('deleted → Checking, then Stale (page gone) on a second check 10+ minutes later', async () => {
    const first = await check('/products/retired-mug');
    expect(first).toMatchObject({ verdict: 'checking', reason: 'page gone' });
    const firstAt = clock;
    clock = new Date(clock.getTime() + 11 * MINUTE);
    expect(await check('/products/retired-mug', { ...first, decidedAt: firstAt })).toMatchObject({
      verdict: 'stale',
      reason: 'page gone',
      tierUsed: 3,
    });
  });

  it("flaky → Can't check", async () => {
    expect(await check('/flaky')).toMatchObject({ verdict: 'cant_check' });
  });

  it('collection → Fresh (page loads)', async () => {
    expect(await check('/collections/summer')).toMatchObject({ verdict: 'fresh', reason: 'page loads', tierUsed: 3 });
  });

  it('renamed → Fresh, tier 1', async () => {
    expect(await check('/products/old-name-tee')).toMatchObject({ verdict: 'fresh', tierUsed: 1 });
  });

  it('event cancelled and event sold out → Stale; event on sale → Fresh', async () => {
    expect(await check('/events/cancelled-meetup')).toMatchObject({ verdict: 'stale', reason: 'event cancelled', tierUsed: 2 });
    expect(await check('/events/sold-out-gig')).toMatchObject({ verdict: 'stale', reason: 'event sold out', tierUsed: 2 });
    expect(await check('/events/lastcall-live')).toMatchObject({ verdict: 'fresh', tierUsed: 2 });
  });

  it('job closed → Stale; job open → Fresh', async () => {
    expect(await check('/jobs/night-manager')).toMatchObject({ verdict: 'stale', reason: 'job closed', tierUsed: 2 });
    expect(await check('/jobs/barista')).toMatchObject({ verdict: 'fresh', tierUsed: 2 });
  });
});
