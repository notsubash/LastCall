import { describe, expect, it } from 'vitest';
import { renderDigest, renderEmail, type EmailData, type EmailEvent, type PostLine } from './emails';

const APP = 'https://lastcall.example';
const post: PostLine = {
  network: 'bluesky',
  channelName: 'fake.bsky.social',
  dueAtLocal: 'Sun 1 Nov, 22:30 (America/New_York)',
  excerpt: 'Last few tees left',
  link: 'https://shop.example.com/products/tee',
  reason: 'sold out',
  evidenceLine: 'Shopify feed: available: false · checked 14:05',
  postId: 'post_1',
  holdId: 7,
  matchKey: 'https://shop.example.com/products/tee',
};
const data: EmailData = {
  post,
  restoredAtLocal: 'Mon 2 Nov, 09:00 (America/New_York)',
  slot: true,
  why: 'No free slot in the next 14 days',
  heldPosts: [post],
};

const HOLD = `${APP}/confirm?action=hold&post=post_1`;
const RESTORE = `${APP}/confirm?action=restore&hold=7`;
const IGNORE = `${APP}/confirm?action=ignore&post=post_1&link=${encodeURIComponent(post.matchKey!)}`;
const htmlHref = (url: string) => `href="${url.replaceAll('&', '&amp;')}"`;

describe('renderEmail (FR-G1, FR-G2, P3-08)', () => {
  it("FR-G2 a media email leaves out the link's reason and evidence: they're about something else", () => {
    const email = renderEmail('media', { ...data, why: 'it answers HTTP 403' }, APP);

    for (const part of [email.text, email.html]) {
      expect(part).toContain(post.excerpt);
      expect(part).not.toContain(post.evidenceLine);
      expect(part).not.toContain(post.link);
    }
  });

  it('FR-C4 a media problem names the post and says nothing changed', () => {
    const email = renderEmail('media', { ...data, why: 'it answers HTTP 403' }, APP);
    expect(email.subject).toContain('Media problem');
    expect(email.text).toContain('it answers HTTP 403');
    expect(email.text).toContain('Lastcall hasn’t changed anything in Buffer.');
  });

  it.each<[EmailEvent, string, string[], string[]]>([
    ['stale', 'Stale: “Last few tees left” · sold out', [HOLD, IGNORE], [RESTORE]],
    ['held', 'Held: “Last few tees left” · sold out', [RESTORE], [HOLD, IGNORE]],
    ['restored', 'Restored: “Last few tees left”', [`${APP}/`], [HOLD, RESTORE, IGNORE]],
    ['cant_restore', 'Can’t restore: “Last few tees left”', [RESTORE], [HOLD, IGNORE]],
    ['heads_up', 'Can’t check: “Last few tees left” · due within 2 hours', [`${APP}/`], [HOLD, RESTORE, IGNORE]],
  ])('%s: subject, every FR-G2 field and its action links, in HTML and text', (event, subject, links, absent) => {
    const email = renderEmail(event, data, APP);

    expect(email.subject).toBe(subject);
    const fields = ['Bluesky', 'fake.bsky.social', post.dueAtLocal, post.excerpt, post.link, 'sold out', post.evidenceLine];
    for (const body of [email.html, email.text]) {
      for (const field of fields) expect(body).toContain(field);
    }
    for (const url of links) {
      expect(email.text).toContain(url);
      expect(email.html).toContain(htmlHref(url));
    }
    for (const url of absent) expect(email.text).not.toContain(url);
  });

  it('reconnect: lists the held posts and the sign-in link (TS-8)', () => {
    const email = renderEmail('reconnect', { heldPosts: [post] }, APP);

    expect(email.subject).toBe('Sign in again: Lastcall lost access to Buffer');
    expect(email.html).toContain(htmlHref(`${APP}/auth/login`));
    for (const body of [email.html, email.text]) {
      expect(body).toContain(`${APP}/auth/login`);
      expect(body).toContain(post.excerpt);
      expect(body).toContain('They stay there until you restore them');
    }
  });

  it('welcome: what Lastcall now does, the sample post, chat alerts, and that it never publishes or edits', () => {
    const email = renderEmail('welcome', {}, APP);

    expect(email.subject).toBe('Lastcall is now checking your Buffer queue');
    for (const body of [email.html, email.text]) {
      for (const line of ['next 30 days', 'checks every link', 'Stale', 'Fresh', 'never publishes', 'never edits your words', 'Slack', 'Discord']) {
        expect(body).toContain(line);
      }
    }
    // One main action, the sample post, then chat alerts
    for (const url of [`${APP}/try/real`, `${APP}/settings#chat`]) expect(email.html).toContain(htmlHref(url));
    expect(email.html.indexOf(htmlHref(`${APP}/try/real`))).toBeLessThan(email.html.indexOf(htmlHref(`${APP}/settings#chat`)));
  });

  it('every email links its settings and opens with the news as a hidden preheader', () => {
    const email = renderEmail('held', { post }, APP);
    expect(email.html).toContain(htmlHref(`${APP}/settings#emails`));
    expect(email.html).toMatch(/<div style="display:none[^"]*">This post is in your Buffer drafts now, so it won’t publish/);
  });

  it('a long post is named by its first words, cut at a word; a Can’t check with no reason shows no blank Why', () => {
    const long = { ...post, excerpt: 'Last few Harbour tees in medium. Grab one before the weekend!', reason: '' };
    const email = renderEmail('heads_up', { post: long }, APP);
    expect(email.subject).toBe('Can’t check: “Last few Harbour tees in medium. Grab…” · due within 2 hours');
    expect(email.text).not.toMatch(/^Why:/m);
  });

  it('FR-G3 the digest subject counts what happened, in the glossary words', () => {
    const items = [
      { event: 'held' as const, data: { post } },
      { event: 'held' as const, data: { post } },
      { event: 'restored' as const, data: { post } },
      { event: 'heads_up' as const, data: { post } },
    ];
    expect(renderDigest(items, APP).subject).toBe('Lastcall digest: 2 Held, 1 Restored, 1 Can’t check');
  });

  it('held without a tag says where to find the post; restored at a slot says why', () => {
    expect(renderEmail('held', { post, tagless: true }, APP).text).toContain('Buffer didn’t accept the held: tag');
    const restored = renderEmail('restored', { post, restoredAtLocal: 'Mon 2 Nov, 09:00', slot: true }, APP).text;
    expect(restored).toContain('Mon 2 Nov, 09:00');
    expect(restored).toContain('next free slot');
  });

  it('a stale email after a failed automatic hold says so', () => {
    expect(renderEmail('stale', { post, couldNotHold: 'Channel needs approval' }, APP).text).toContain('Channel needs approval');
  });

  it('escapes post text in HTML and strips newlines from the subject', () => {
    const email = renderEmail('stale', { post: { ...post, excerpt: '<script>alert(1)</script> & co', channelName: 'A\r\nBcc: x' } }, APP);

    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('&amp; co');
    expect(email.subject).not.toMatch(/[\r\n]/);
  });

  it('the stale text body reads as expected', () => {
    expect(renderEmail('stale', { post }, APP).text).toMatchInlineSnapshot(`
      "Stale: “Last few tees left” · sold out

      The link in this post is Stale: sold out. The post is still scheduled, and Lastcall hasn’t changed anything in Buffer.

      Post: fake.bsky.social on Bluesky, scheduled Sun 1 Nov, 22:30 (America/New_York)
      Text: Last few tees left
      Link: https://shop.example.com/products/tee
      Evidence: Shopify feed: available: false · checked 14:05

      Hold this post: https://lastcall.example/confirm?action=hold&post=post_1

      Ignore this link: https://lastcall.example/confirm?action=ignore&post=post_1&link=https%3A%2F%2Fshop.example.com%2Fproducts%2Ftee

      Lastcall · Built on the Buffer API
      Email settings: https://lastcall.example/settings#emails"
    `);
  });
});
