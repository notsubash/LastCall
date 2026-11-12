import { describe, expect, it } from 'vitest';
import { reasonWords } from './evidence';

describe('reasonWords', () => {
  it.each([
    ['rate_limited', 'the site asked Lastcall to slow down, so it waits before checking again'],
    ['timeout', 'the site took more than 10 seconds to answer'],
    ['network', 'the site couldn’t be reached'],
    ['blocked', 'the site blocks automated checks'],
    ['oversized', 'the page is larger than 2 MB'],
    ['too_many_redirects', 'the link redirects more than 5 times'],
    ['private_address', 'the link points to a private network address'],
  ])('a fetch that failed with %s says so in words', (code, words) => {
    expect(reasonWords(code)).toBe(words);
  });

  it.each(['sold out', 'HTTP 503', 'structured data disagrees', 'this site doesn’t allow automated checks'])('“%s” is already in words, and stays', (reason) => {
    expect(reasonWords(reason)).toBe(reason);
  });
});
