import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { listTimeline } from '../db/queue';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';
import { checkDueCards } from './cardJob';

const NOW = new Date('2026-11-05T12:00:00.000Z');
const DUE = '2026-11-10T12:00:00.000Z';
const HOUR = 3_600_000;
const PAGE = 'https://shop.example.com/products/tee';
const IMAGE = 'https://shop.example.com/tee.png';
const CARD = `<title>Tee</title><meta property="og:title" content="Lastcall Tee"><meta property="og:image" content="/tee.png">`;

const page = (body: string, status = 200): FetchResult => ({ ok: true, status, url: PAGE, finalUrl: PAGE, redirects: [], contentType: 'text/html', body });
const image = (status: number, contentType = 'image/png'): FetchResult => ({ ok: true, status, url: IMAGE, finalUrl: IMAGE, redirects: [], contentType, body: '' });

describe('link card check job (ADR-0011)', () => {
  let db: Database;
  let clock: Date;
  let fetched: { url: string; options?: FetchOptions }[];
  let answers: Map<string, FetchResult>;
  const deps = () => ({
    db,
    now: () => clock,
    fetchPage: async (url: string, options?: FetchOptions) => {
      fetched.push({ url, ...(options && { options }) });
      return answers.get(url) ?? { ok: false as const, error: 'network' as const, redirects: [] };
    },
  });
  const link = () => db.prepare('SELECT card_problem, card_checked_at FROM links').get() as { card_problem: string | null; card_checked_at: string | null };
  const emails = () => db.prepare('SELECT event, dedupe_key, post_id, refs FROM notifications').all();
  const addLink = (checker = 'page') => {
    db.prepare('INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, ?, ?)').run(PAGE, PAGE, checker, NOW.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p1', ?, 'text')").run(PAGE);
  };

  beforeEach(() => {
    db = openDb(':memory:');
    clock = NOW;
    fetched = [];
    answers = new Map([
      [PAGE, page(CARD)],
      [IMAGE, image(200)],
    ]);
    db.prepare("INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)").run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', 'scheduled', ?, 'tee', 'h', ?)`,
    ).run(DUE, NOW.toISOString());
  });
  afterEach(() => db.close());

  it('a card whose title and image load: the page, then the image by peek; nothing to tell', async () => {
    addLink();

    expect(await checkDueCards(deps())).toBe(1);

    expect(fetched).toEqual([{ url: PAGE }, { url: IMAGE, options: { peek: true } }]);
    expect(link()).toEqual({ card_problem: null, card_checked_at: NOW.toISOString() });
    expect(emails()).toEqual([]);
  });

  it('a preview image that answers 404: stored and shown on the timeline; no email, never a hold', async () => {
    addLink();
    answers.set(IMAGE, image(404, 'text/html'));

    await checkDueCards(deps());
    clock = new Date(NOW.getTime() + 7 * HOUR);
    await checkDueCards(deps());

    expect(link().card_problem).toBe('its preview image answers HTTP 404');
    expect(emails()).toEqual([]);
    expect(listTimeline(db, 1)[0]!.cardProblems).toEqual(['its preview image answers HTTP 404']);
    expect(db.prepare('SELECT count(*) AS n FROM holds').get()).toEqual({ n: 0 });
  });

  it('rechecks a link only after 6 hours', async () => {
    addLink();
    await checkDueCards(deps());
    clock = new Date(NOW.getTime() + 5 * HOUR);

    expect(await checkDueCards(deps())).toBe(0);
    clock = new Date(NOW.getTime() + 6 * HOUR);
    expect(await checkDueCards(deps())).toBe(1);
  });

  it('a page that fails or answers an error is the verdict engine’s business: no card finding, the last one stands', async () => {
    addLink();
    answers.set(IMAGE, image(404, 'text/html'));
    await checkDueCards(deps());
    answers.set(PAGE, page('gone', 404));
    clock = new Date(NOW.getTime() + 6 * HOUR);

    await checkDueCards(deps());

    expect(link().card_problem).toBe('its preview image answers HTTP 404');
  });

  it('an image fetch that fails proves nothing: the last finding stands', async () => {
    addLink();
    answers.set(IMAGE, image(404, 'text/html'));
    await checkDueCards(deps());
    answers.delete(IMAGE);
    clock = new Date(NOW.getTime() + 6 * HOUR);

    await checkDueCards(deps());

    expect(link().card_problem).toBe('its preview image answers HTTP 404');
  });

  it.each(['walled', 'youtube-oembed', 'shortener', 'unrouted'])('skips a %s link: no card to read there', async (checker) => {
    addLink(checker);
    expect(await checkDueCards(deps())).toBe(0);
    expect(fetched).toEqual([]);
  });

  it('skips a link whose only post left the queue', async () => {
    addLink();
    db.prepare("UPDATE posts SET left_queue_at = ? WHERE id = 'p1'").run(NOW.toISOString());
    expect(await checkDueCards(deps())).toBe(0);
  });
});
