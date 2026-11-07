import { describe, expect, it } from 'vitest';
import { renderEmail, type EmailData, type EmailEvent, type PostLine } from './emails';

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
    expect(email.text).toContain('Lastcall changed nothing in Buffer.');
  });

  it.each<[EmailEvent, string, string[], string[]]>([
    ['stale', 'Stale: sold out · fake.bsky.social', [HOLD, IGNORE], [RESTORE]],
    ['held', 'Held: sold out · fake.bsky.social', [RESTORE], [HOLD, IGNORE]],
    ['restored', 'Restored · fake.bsky.social', [], [HOLD, RESTORE, IGNORE]],
    ['cant_restore', 'Can’t restore · fake.bsky.social', [RESTORE], [HOLD, IGNORE]],
    ['heads_up', 'Can’t check a post due soon · fake.bsky.social', [], [HOLD, RESTORE, IGNORE]],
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

    expect(email.subject).toBe('Reconnect Lastcall to Buffer');
    for (const body of [email.html, email.text]) {
      expect(body).toContain(`${APP}/auth/login`);
      expect(body).toContain(post.excerpt);
      expect(body).toContain('stay in your Buffer drafts until you restore them');
    }
  });

  it('held without a tag says where to find the post; restored at a slot says why', () => {
    expect(renderEmail('held', { post, tagless: true }, APP).text).toContain("Buffer didn’t let Lastcall add the held: tag");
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
      "Stale: sold out · fake.bsky.social

      A link in this scheduled post is no longer true. Lastcall changed nothing in Buffer.

      Post: fake.bsky.social on Bluesky, scheduled Sun 1 Nov, 22:30 (America/New_York)
      Text: Last few tees left
      Link: https://shop.example.com/products/tee
      Why: sold out
      Evidence: Shopify feed: available: false · checked 14:05

      Hold this post: https://lastcall.example/confirm?action=hold&post=post_1

      Ignore this link: https://lastcall.example/confirm?action=ignore&post=post_1&link=https%3A%2F%2Fshop.example.com%2Fproducts%2Ftee

      Lastcall · Built on the Buffer API"
    `);
  });
});
