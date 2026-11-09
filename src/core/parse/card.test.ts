import { describe, expect, it } from 'vitest';
import type { FetchResult } from '../../fetcher/fetcher';
import { cardProblem, parseCard } from './card';

const PAGE = 'https://shop.example.com/products/tee';
const ok = (status: number, contentType: string): FetchResult => ({ ok: true, status, url: 'x', finalUrl: 'x', redirects: [], contentType, body: '' });

describe('parseCard', () => {
  it.each<[string, string, ReturnType<typeof parseCard>]>([
    [
      'og: tags, a relative image made absolute',
      '<meta property="og:title" content="Lastcall Tee"><meta property="og:image" content="/img/tee.png">',
      { title: 'Lastcall Tee', image: 'https://shop.example.com/img/tee.png' },
    ],
    ['twitter: tags when there are no og: tags', `<meta name='twitter:title' content='Tee'><meta name="twitter:image" content="https://cdn.x/t.jpg">`, { title: 'Tee', image: 'https://cdn.x/t.jpg' }],
    ['content before property, any case', '<META content="Tee" PROPERTY="og:title">', { title: 'Tee' }],
    ['the <title> when there is no og:title', '<title> Lastcall Tee </title>', { title: 'Lastcall Tee' }],
    ['og:title wins over <title>', '<title>Page</title><meta property="og:title" content="Card">', { title: 'Card' }],
    ['the first og:image of several', '<meta property="og:image" content="https://a/1.png"><meta property="og:image" content="https://a/2.png">', { image: 'https://a/1.png' }],
    ['nothing at all', '<p>hi</p>', {}],
    ['an empty title is no title', '<meta property="og:title" content="  "><title></title>', {}],
  ])('%s', (_, html, card) => {
    expect(parseCard(html, PAGE)).toEqual(card);
  });
});

describe('cardProblem', () => {
  const card = { title: 'Tee', image: 'https://cdn.x/t.png' };
  it.each<[string, Parameters<typeof cardProblem>[0], FetchResult | undefined, string | undefined]>([
    ['a title and an image that loads', card, ok(200, 'image/png'), undefined],
    ['a title and no image: a text card is fine', { title: 'Tee' }, undefined, undefined],
    ['no title', { image: card.image }, ok(200, 'image/png'), 'its link card has no title'],
    ['the image answers 404', card, ok(404, 'text/html'), 'its preview image answers HTTP 404'],
    ['the image answers 403', card, ok(403, 'text/html'), 'its preview image answers HTTP 403'],
    ['the image is a web page', card, ok(200, 'text/html'), "its preview image isn't an image"],
    ['a busy server proves nothing', card, ok(503, 'text/html'), undefined],
    ['rate limited proves nothing', card, ok(429, 'text/html'), undefined],
    ['a failed fetch proves nothing', card, { ok: false, error: 'timeout', redirects: [] }, undefined],
  ])('%s', (_, c, res, problem) => {
    expect(cardProblem(c, res)).toBe(problem);
  });
});
