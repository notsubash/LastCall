import { describe, expect, it } from 'vitest';
import { challengeFor, createState, createVerifier } from './pkce';

describe('challengeFor', () => {
  it('matches the RFC 7636 Appendix B example', () => {
    expect(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });
});

describe('createVerifier', () => {
  it('produces 1,000 verifiers from the unreserved set, 43-128 chars', () => {
    const verifiers = Array.from({ length: 1000 }, createVerifier);
    for (const v of verifiers) {
      expect(v).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
      expect(v).toHaveLength(64);
    }
    expect(new Set(verifiers).size).toBe(1000);
  });
});

describe('createState', () => {
  it('returns distinct values of at least 43 chars', () => {
    const a = createState();
    const b = createState();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(b.length).toBeGreaterThanOrEqual(43);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
