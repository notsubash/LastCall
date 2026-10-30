import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isMovedToListing, parseHttp } from './http';

const AT = new Date('2026-10-30T12:00:00Z');

function fixture(name: string): { status: number; source: string; finalUrl: string } {
  return JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/http/${name}.json`, import.meta.url), 'utf8'));
}
const res = (status: number, url: string, finalUrl = url) => ({ status, url, finalUrl });

describe('parseHttp (tier 3)', () => {
  it('Lever closed job 404 → gone, page gone', () => {
    const f = fixture('lever-closed-404');
    expect(parseHttp({ status: f.status, url: f.source, finalUrl: f.finalUrl }, AT)).toMatchObject({
      tier: 3,
      source: 'http',
      says: 'gone',
      reason: 'page gone',
    });
  });

  it('Greenhouse closed job redirected to ?error=true → moved', () => {
    const f = fixture('greenhouse-error-true');
    expect(parseHttp({ status: f.status, url: f.source, finalUrl: f.finalUrl }, AT)).toMatchObject({
      says: 'moved',
      reason: 'page moved',
      detail: `redirected to ${f.finalUrl}`,
    });
  });

  it('410 → gone', () => {
    expect(parseHttp(res(410, 'https://s.test/p'), AT).says).toBe('gone');
  });

  it('200 with no data → available, page loads', () => {
    expect(parseHttp(res(200, 'https://www.amazon.test/dp/X'), AT)).toMatchObject({ says: 'available', detail: 'page loads' });
  });

  it.each([
    'https://s.test/account/login?return_url=/products/tee',
    'https://accounts.s.test/signin',
    'https://s.test/users/sign_in',
    'https://s.test/auth?next=/events/gig',
  ])('a redirect to a sign-in page (%s) → none, never moved', (finalUrl) => {
    expect(parseHttp(res(200, 'https://s.test/products/tee', finalUrl), AT)).toMatchObject({ says: 'none', detail: 'redirected to sign-in' });
  });

  it('500 → none', () => {
    expect(parseHttp(res(500, 'https://s.test/p'), AT)).toMatchObject({ says: 'none', detail: 'HTTP 500' });
  });
});

describe('isMovedToListing', () => {
  it.each([
    ['https://s.test/products/tee', 'https://s.test/'],
    ['https://s.test/products/tee', 'https://s.test/collections/all'],
    ['https://j.test/acme/jobs/123', 'https://j.test/acme/jobs?error=true'],
    ['https://w.test/j/abc', 'https://w.test/j/abc?not_found=true'],
  ])('%s → %s is moved', (from, to) => {
    expect(isMovedToListing(new URL(from), new URL(to))).toBe(true);
  });

  it.each([
    ['http://shop.test/products/tee', 'https://www.shop.test/en-gb/products/tee'],
    ['https://shop.test/en-gb/products/tee', 'https://shop.test/products/tee'],
    ['https://s.test/products/old', 'https://s.test/products/new'],
    ['https://s.test/a/b', 'https://s.test/a/b/'],
    ['https://s.test/', 'https://s.test/'],
    ['https://blog.test/2026/10/post', 'https://blog.test/post'],
    ['https://s.test/a/b/c', 'https://s.test/a/b'],
    ['https://shop.test/discount/SAVE10', 'https://shop.test/'],
    ['https://s.test/home', 'https://s.test/'],
    ['https://s.test/index.html', 'https://s.test/'],
  ])('%s → %s is not moved', (from, to) => {
    expect(isMovedToListing(new URL(from), new URL(to))).toBe(false);
  });
});
