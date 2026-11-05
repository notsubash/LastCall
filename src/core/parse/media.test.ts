import { describe, expect, it } from 'vitest';
import type { FetchResult } from '../../fetcher/fetcher';
import { mediaProblem, signedExpiry } from './media';

const DUE = new Date('2026-11-10T12:00:00Z');
const IMAGE = 'https://cdn.test/a.png';

const answer = (over: Partial<Extract<FetchResult, { ok: true }>> = {}): FetchResult => ({
  ok: true,
  status: 200,
  url: IMAGE,
  finalUrl: IMAGE,
  redirects: [],
  contentType: 'image/png',
  body: '',
  ...over,
});

describe('signedExpiry', () => {
  it.each([
    ['S3: X-Amz-Date plus X-Amz-Expires', 'https://s3.test/a.png?X-Amz-Date=20261105T120000Z&X-Amz-Expires=3600', '2026-11-05T13:00:00.000Z'],
    ['S3 parameters in any case', 'https://s3.test/a.png?x-amz-date=20261105T120000Z&x-amz-expires=60', '2026-11-05T12:01:00.000Z'],
    ['CloudFront: Expires in epoch seconds', 'https://cf.test/a.png?Expires=1793880000&Signature=x', '2026-11-05T12:00:00.000Z'],
    ['Azure: se as a time', 'https://blob.test/a.png?sv=2024&se=2026-11-06T00%3A00%3A00Z&sig=x', '2026-11-06T00:00:00.000Z'],
  ])('%s', (_, url, expected) => {
    expect(signedExpiry(new URL(url))?.toISOString()).toBe(expected);
  });

  it.each([
    ['a plain URL', 'https://cdn.test/a.png'],
    ['X-Amz-Expires with no date', 'https://s3.test/a.png?X-Amz-Expires=3600'],
    ['a garbled date', 'https://s3.test/a.png?X-Amz-Date=nope&X-Amz-Expires=3600'],
    ['Expires that is not a number', 'https://cf.test/a.png?Expires=soon'],
    ['se that is not a time', 'https://blob.test/a.png?se=later&sig=x'],
    ['Expires on an unsigned URL (a cache hint)', 'https://cdn.test/a.png?expires=3600'],
    ['se on an unsigned URL', 'https://cdn.test/a.png?se=2024'],
  ])('%s has no expiry', (_, url) => {
    expect(signedExpiry(new URL(url))).toBeUndefined();
  });
});

describe('mediaProblem (P5-06)', () => {
  it('a direct 200 image has no problem', () => {
    expect(mediaProblem(answer(), IMAGE, DUE)).toBeUndefined();
  });

  it('a video has no problem', () => {
    expect(mediaProblem(answer({ contentType: 'video/mp4' }), IMAGE, DUE)).toBeUndefined();
  });

  it('flags a redirecting image: Buffer needs a direct link', () => {
    expect(mediaProblem(answer({ redirects: ['https://cdn.test/b.png'] }), IMAGE, DUE)).toBe('it redirects, and Buffer needs a direct link');
  });

  it('flags a 403 image', () => {
    expect(mediaProblem(answer({ status: 403, contentType: 'text/html' }), IMAGE, DUE)).toBe('it answers HTTP 403');
  });

  it.each([429, 500, 503])('HTTP %i says nothing: a busy or failing server is not a finding', (status) => {
    expect(mediaProblem(answer({ status, contentType: 'text/plain' }), IMAGE, DUE)).toBeUndefined();
  });

  it('flags a signed URL that expires before the post is due', () => {
    const url = 'https://s3.test/a.png?X-Amz-Date=20261105T120000Z&X-Amz-Expires=3600';
    expect(mediaProblem(answer({ url }), url, DUE)).toBe('its signed link expires before the post is due');
  });

  it('a signed URL that outlives the post is fine', () => {
    const url = 'https://s3.test/a.png?X-Amz-Date=20261105T120000Z&X-Amz-Expires=2592000';
    expect(mediaProblem(answer({ url }), url, DUE)).toBeUndefined();
  });

  it('flags something that is not an image or a video', () => {
    expect(mediaProblem(answer({ contentType: 'text/html; charset=utf-8' }), IMAGE, DUE)).toBe("it isn't an image or a video");
  });

  it.each(['timeout', 'network', 'blocked', 'rate_limited'] as const)("%s says nothing: a failed check isn't a finding", (error) => {
    expect(mediaProblem({ ok: false, error, redirects: [] }, IMAGE, DUE)).toBeUndefined();
  });

  it('the expiry still counts when the check itself failed: it needs no answer', () => {
    const url = 'https://s3.test/a.png?X-Amz-Date=20261105T120000Z&X-Amz-Expires=3600';
    expect(mediaProblem({ ok: false, error: 'timeout', redirects: [] }, url, DUE)).toBe('its signed link expires before the post is due');
  });

});
