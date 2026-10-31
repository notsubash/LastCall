import { createHash, randomBytes } from 'node:crypto';
import { SCOPES } from '../../src/auth/oauth';
import type { TokenPair } from '../../src/db/accounts';

const TOKEN_URL = 'https://auth.buffer.com/token';

/** Every token this server issues starts with one of these, so tests can scan output for leaks. */
export const MOCK_ACCESS_PREFIX = 'mock-access-';
export const MOCK_REFRESH_PREFIX = 'mock-refresh-';

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Every token issued for one grant, from sign-in through each rotation. */
type Chain = { revoked: boolean };

/**
 * A fake of https://auth.buffer.com/token with real rotation.
 * A code is single-use: any attempt to redeem it, good or bad, burns it.
 * A refresh token works once. Reusing a spent one revokes the whole chain and answers `invalid_grant`.
 * Non-token URLs go to `bufferFetch`; without one they throw.
 */
export function createMockTokenServer(bufferFetch?: typeof fetch) {
  const challenges = new Map<string, string>();
  const accessTokens = new Map<string, Chain>();
  const refreshTokens = new Map<string, { chain: Chain; spent: boolean }>();
  let calls = 0;
  let refreshCalls = 0;
  let nextFailure: 'invalid_grant' | 'network' | 'timeout' | undefined;
  let parked: Promise<void> | undefined;

  const issue = (chain: Chain): TokenPair => {
    const pair = {
      access_token: MOCK_ACCESS_PREFIX + randomBytes(16).toString('hex'),
      refresh_token: MOCK_REFRESH_PREFIX + randomBytes(16).toString('hex'),
      expires_in: 3600,
    };
    accessTokens.set(pair.access_token, chain);
    refreshTokens.set(pair.refresh_token, { chain, spent: false });
    return pair;
  };
  const issued = (chain: Chain) => json({ ...issue(chain), token_type: 'Bearer', scope: SCOPES }, 200);

  const redeemCode = (form: URLSearchParams): Response => {
    const code = form.get('code') ?? '';
    const challenge = challenges.get(code);
    challenges.delete(code);
    const verifier = form.get('code_verifier') ?? '';
    const s256 = createHash('sha256').update(verifier, 'ascii').digest('base64url');
    if (challenge === undefined || s256 !== challenge) return json({ error: 'invalid_grant' }, 400);
    return issued({ revoked: false });
  };

  const rotate = (form: URLSearchParams): Response => {
    refreshCalls += 1;
    if (!form.get('client_id') || !form.get('client_secret')) return json({ error: 'invalid_client' }, 401);
    if (nextFailure === 'invalid_grant') {
      nextFailure = undefined;
      return json({ error: 'invalid_grant' }, 400);
    }
    const entry = refreshTokens.get(form.get('refresh_token') ?? '');
    if (!entry || entry.chain.revoked) return json({ error: 'invalid_grant' }, 400);
    if (entry.spent) {
      entry.chain.revoked = true;
      return json({ error: 'invalid_grant' }, 400);
    }
    entry.spent = true;
    return issued(entry.chain);
  };

  const tokenEndpoint = async (init?: RequestInit): Promise<Response> => {
    calls += 1;
    const contentType = new Headers(init?.headers).get('content-type');
    if (init?.method !== 'POST' || contentType !== 'application/x-www-form-urlencoded') {
      return json({ error: 'invalid_request' }, 400);
    }
    const form = new URLSearchParams(String(init.body));
    const grantType = form.get('grant_type');
    // The server acts on the request as it arrives; only the answer waits for a hold or gets lost.
    const response =
      grantType === 'authorization_code'
        ? redeemCode(form)
        : grantType === 'refresh_token'
          ? rotate(form)
          : json({ error: 'unsupported_grant_type' }, 400);
    if (parked) await parked;
    if (nextFailure === 'network') {
      nextFailure = undefined;
      throw new TypeError('fetch failed');
    }
    if (nextFailure === 'timeout') {
      // What fetch raises once the client's AbortSignal.timeout fires, without waiting 10 seconds.
      nextFailure = undefined;
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }
    return response;
  };

  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === TOKEN_URL) return tokenEndpoint(init);
    if (!bufferFetch) throw new Error(`mock token server: unexpected request to ${url}`);
    return bufferFetch(input, init);
  }) as typeof fetch;

  return {
    fetch: fakeFetch,
    issueCode(challenge: string): string {
      const code = `mock-code-${randomBytes(12).toString('hex')}`;
      challenges.set(code, challenge);
      return code;
    },
    /** A grant as if the user had just signed in. */
    seedGrant(): TokenPair {
      return issue({ revoked: false });
    },
    isAccessTokenValid(token: string): boolean {
      const chain = accessTokens.get(token);
      return chain !== undefined && !chain.revoked;
    },
    /** Parks every token response until the returned function is called. */
    hold(): () => void {
      let release!: () => void;
      parked = new Promise((resolve) => (release = resolve));
      return () => {
        parked = undefined;
        release();
      };
    },
    /** The next token request answers `invalid_grant`, or is acted on and then its response is lost or times out. */
    failNext(kind: 'invalid_grant' | 'network' | 'timeout'): void {
      nextFailure = kind;
    },
    /** Token-endpoint calls only. */
    get calls(): number {
      return calls;
    },
    /** `grant_type=refresh_token` calls only. */
    get refreshCalls(): number {
      return refreshCalls;
    },
  };
}
