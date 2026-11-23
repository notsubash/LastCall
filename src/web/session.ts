import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { getSignedCookie } from 'hono/cookie';
import { getGrantForUser, getUser } from '../db/accounts';
import { markSeen } from '../db/usage';
import type { AppDeps } from './app';

export const SESSION_COOKIE = 'lc_session';

type Session = {
  user: NonNullable<ReturnType<typeof getUser>>;
  grant: NonNullable<ReturnType<typeof getGrantForUser>>;
};

/** A valid signature, a live epoch and an attached grant, or undefined. No Buffer request. Stamps the user as seen (hourly). */
export async function readSession(c: Context, deps: AppDeps): Promise<Session | undefined> {
  const session = await getSignedCookie(c, deps.config.sessionSecret, SESSION_COOKIE);
  const match = typeof session === 'string' ? /^(\d+)\.(\d+)$/.exec(session) : null;
  if (!match) return undefined;
  const user = getUser(deps.db, Number(match[1]));
  const grant = user && user.sessionEpoch === Number(match[2]) ? getGrantForUser(deps.db, user.id) : undefined;
  if (!user || !grant) return undefined;
  markSeen(deps.db, user.id, deps.now());
  return { user, grant };
}

/** Base64url HMAC-SHA256 of `csrf.<userId>.<epoch>`: a new session epoch invalidates every form. */
export function csrfToken(secret: string, userId: number, epoch: number): string {
  return createHmac('sha256', secret).update(`csrf.${userId}.${epoch}`).digest('base64url');
}

export function verifyCsrf(secret: string, userId: number, epoch: number, token: string | undefined): boolean {
  if (!token) return false;
  const expected = Buffer.from(csrfToken(secret, userId, epoch));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
