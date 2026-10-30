import { createHash, randomBytes } from 'node:crypto';

// PKCE (RFC 7636, S256) and OAuth state helpers.

// 48 random bytes → 64 base64url chars, all within the RFC 7636 unreserved set.
export function createVerifier(): string {
  return randomBytes(48).toString('base64url');
}

export function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

export function createState(): string {
  return randomBytes(32).toString('base64url');
}
