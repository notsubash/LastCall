import { describe, expect, it } from 'vitest';
import { csrfToken, verifyCsrf } from './session';

const SECRET = 'session-secret-for-tests-0123456789abcdef';

describe('csrfToken / verifyCsrf', () => {
  it('round-trips for the same user and epoch', () => {
    const token = csrfToken(SECRET, 7, 2);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifyCsrf(SECRET, 7, 2, token)).toBe(true);
  });

  it.each([
    { name: 'another user', userId: 8, epoch: 2, token: () => csrfToken(SECRET, 7, 2) },
    { name: 'another epoch', userId: 7, epoch: 3, token: () => csrfToken(SECRET, 7, 2) },
    { name: 'another secret', userId: 7, epoch: 2, token: () => csrfToken(`${SECRET}x`, 7, 2) },
    { name: 'a truncated token', userId: 7, epoch: 2, token: () => csrfToken(SECRET, 7, 2).slice(1) },
    { name: 'an empty token', userId: 7, epoch: 2, token: () => '' },
    { name: 'no token', userId: 7, epoch: 2, token: () => undefined },
  ])('rejects $name', ({ userId, epoch, token }) => {
    expect(verifyCsrf(SECRET, userId, epoch, token())).toBe(false);
  });
});
