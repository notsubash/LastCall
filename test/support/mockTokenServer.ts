import { createHash, randomBytes } from 'node:crypto';

const TOKEN_URL = 'https://auth.buffer.com/token';
const SCOPES = 'account:read posts:read posts:write offline_access';

/** Every token this server issues starts with one of these, so tests can scan output for leaks. */
export const MOCK_ACCESS_PREFIX = 'mock-access-';
export const MOCK_REFRESH_PREFIX = 'mock-refresh-';

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * A fake of https://auth.buffer.com/token (code exchange only, for now).
 * A code is single-use: any attempt to redeem it, good or bad, burns it.
 * Non-token URLs go to `bufferFetch`; without one they throw.
 */
export function createMockTokenServer(bufferFetch?: typeof fetch) {
  const challenges = new Map<string, string>();
  let calls = 0;

  const tokenEndpoint = async (init?: RequestInit): Promise<Response> => {
    calls += 1;
    const contentType = new Headers(init?.headers).get('content-type');
    if (init?.method !== 'POST' || contentType !== 'application/x-www-form-urlencoded') {
      return json({ error: 'invalid_request' }, 400);
    }
    const form = new URLSearchParams(String(init.body));
    if (form.get('grant_type') !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400);

    const code = form.get('code') ?? '';
    const challenge = challenges.get(code);
    challenges.delete(code);
    const verifier = form.get('code_verifier') ?? '';
    const s256 = createHash('sha256').update(verifier, 'ascii').digest('base64url');
    if (challenge === undefined || s256 !== challenge) return json({ error: 'invalid_grant' }, 400);

    return json(
      {
        access_token: MOCK_ACCESS_PREFIX + randomBytes(16).toString('hex'),
        refresh_token: MOCK_REFRESH_PREFIX + randomBytes(16).toString('hex'),
        expires_in: 3600,
        token_type: 'Bearer',
        scope: SCOPES,
      },
      200,
    );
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
    /** Token-endpoint calls only. */
    get calls(): number {
      return calls;
    },
  };
}
