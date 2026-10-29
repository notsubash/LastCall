import { describe, expect, it } from 'vitest';
import { open, seal } from './seal';

const key = Buffer.alloc(32, 7);
const otherKey = Buffer.alloc(32, 9);

// Replace the character at index i with a different base64url character.
const flipChar = (s: string, i: number): string =>
  s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);

const flipPart = (sealed: string, part: number): string => {
  const parts = sealed.split('.');
  parts[part] = flipChar(parts[part]!, 0);
  return parts.join('.');
};

describe('seal / open', () => {
  it('round trips', () => {
    const t = 'access-token-abc123';
    expect(open(seal(t, key), key)).toBe(t);
  });

  it('round trips an empty string and unicode', () => {
    expect(open(seal('', key), key)).toBe('');
    expect(open(seal('tök€n ✓', key), key)).toBe('tök€n ✓');
  });

  it('produces v1.<iv>.<ciphertext>.<tag> in base64url', () => {
    const sealed = seal('access-token-abc123', key);
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const [, iv, , tag] = sealed.split('.');
    expect(Buffer.from(iv!, 'base64url')).toHaveLength(12);
    expect(Buffer.from(tag!, 'base64url')).toHaveLength(16);
  });

  it('throws when one ciphertext character is flipped', () => {
    const sealed = seal('access-token-abc123', key);
    expect(() => open(flipPart(sealed, 2), key)).toThrow();
  });

  it('throws when one tag character is flipped', () => {
    const sealed = seal('access-token-abc123', key);
    expect(() => open(flipPart(sealed, 3), key)).toThrow();
  });

  it('throws when the IV is changed', () => {
    const sealed = seal('access-token-abc123', key);
    expect(() => open(flipPart(sealed, 1), key)).toThrow();
  });

  it('throws with a different 32-byte key', () => {
    const sealed = seal('access-token-abc123', key);
    expect(() => open(sealed, otherKey)).toThrow();
  });

  it.each([
    { name: 'wrong prefix', mutate: (s: string) => s.replace(/^v1\./, 'v2.') },
    { name: 'missing prefix', mutate: (s: string) => s.slice(3) },
    { name: 'five parts', mutate: (s: string) => `${s}.AAAA` },
    { name: 'empty string', mutate: () => '' },
    { name: 'empty tag', mutate: (s: string) => s.replace(/\.[^.]+$/, '.') },
  ])('throws on a malformed value: $name', ({ mutate }) => {
    const sealed = seal('access-token-abc123', key);
    expect(() => open(mutate(sealed), key)).toThrow();
  });

  it('uses a fresh IV each time', () => {
    expect(seal('x', key)).not.toBe(seal('x', key));
  });

  it('does not contain the plaintext', () => {
    const t = 'access-token-abc123';
    expect(seal(t, key)).not.toContain(t);
  });
});
