import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oEmbedUrl, parseOEmbed } from './oembed';

const AT = new Date('2026-10-30T12:00:00Z');
const fixture = (name: string): { status: number; body: string } =>
  JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/youtube/${name}.json`, import.meta.url), 'utf8'));

describe('parseOEmbed (YouTube, tier 1)', () => {
  it('200 → available', () => {
    expect(parseOEmbed(fixture('ok-200'), AT)).toMatchObject({ tier: 1, source: 'youtube-oembed', says: 'available', detail: 'video available' });
  });

  it.each(['bad-400', 'missing-404'])('%s → gone, video removed', (name) => {
    expect(parseOEmbed(fixture(name), AT)).toMatchObject({ says: 'gone', reason: 'video removed' });
  });

  it.each([401, 403])('%i → none until E6 settles it', (status) => {
    expect(parseOEmbed({ status, body: 'Unauthorized' }, AT)).toMatchObject({ says: 'none', detail: 'private or embedding disabled' });
  });

  it('a 200 that is not oEmbed JSON → none', () => {
    expect(parseOEmbed({ status: 200, body: '<html>' }, AT).says).toBe('none');
  });

  it('500 → none', () => {
    expect(parseOEmbed({ status: 500, body: '' }, AT)).toMatchObject({ says: 'none', detail: 'HTTP 500' });
  });
});

describe('oEmbedUrl', () => {
  it('encodes the video URL', () => {
    expect(oEmbedUrl('https://youtu.be/abc?t=1')).toBe(
      'https://www.youtube.com/oembed?url=https%3A%2F%2Fyoutu.be%2Fabc%3Ft%3D1&format=json',
    );
  });
});
