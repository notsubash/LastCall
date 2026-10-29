import { describe, expect, it } from 'vitest';
import type { Config } from '../config';
import { authorizeUrl, exchangeCode, OAuthError, SCOPES } from './oauth';

const config = {
  clientId: 'client-test-id',
  clientSecret: 'client-secret-SHOULD-NEVER-LEAK',
  redirectUri: 'https://localhost:3443/auth/callback',
} as Config;

type Call = { url: string; init: RequestInit | undefined };

function fakeFetch(respond: () => Response) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('authorizeUrl', () => {
  const url = new URL(authorizeUrl(config, 'state-123', 'challenge-abc'));

  it('points at the Buffer authorize endpoint', () => {
    expect(`${url.origin}${url.pathname}`).toBe('https://auth.buffer.com/auth');
  });

  it('has exactly the 8 parameters with the right values', () => {
    expect([...url.searchParams.keys()].sort()).toEqual(
      [
        'client_id',
        'redirect_uri',
        'response_type',
        'scope',
        'state',
        'code_challenge',
        'code_challenge_method',
        'prompt',
      ].sort(),
    );
    expect(url.searchParams.get('client_id')).toBe('client-test-id');
    expect(url.searchParams.get('redirect_uri')).toBe('https://localhost:3443/auth/callback');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('state-123');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-abc');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('prompt')).toBe('consent');
  });

  it('requests exactly the 4 scopes', () => {
    expect(url.searchParams.get('scope')!.split(' ').sort()).toEqual(
      ['account:read', 'posts:read', 'posts:write', 'offline_access'].sort(),
    );
    expect(SCOPES).toBe('account:read posts:read posts:write offline_access');
  });

  it('never carries the client secret', () => {
    expect(url.toString()).not.toContain(config.clientSecret);
  });
});

describe('exchangeCode', () => {
  it('posts a form-encoded code exchange with all 6 fields and returns the pair', async () => {
    const fake = fakeFetch(() =>
      json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, token_type: 'Bearer', scope: SCOPES }),
    );

    const pair = await exchangeCode(config, fake.fn, 'the-code', 'the-verifier');

    expect(pair).toEqual({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe('https://auth.buffer.com/token');
    expect(call!.init?.method).toBe('POST');
    expect(new Headers(call!.init?.headers).get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(call!.init?.signal).toBeInstanceOf(AbortSignal);
    const form = new URLSearchParams(String(call!.init?.body));
    expect(Object.fromEntries(form)).toEqual({
      client_id: 'client-test-id',
      client_secret: 'client-secret-SHOULD-NEVER-LEAK',
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: 'https://localhost:3443/auth/callback',
      code_verifier: 'the-verifier',
    });
  });

  it('throws OAuthError carrying only the error field on invalid_grant', async () => {
    const fake = fakeFetch(() =>
      json({ error: 'invalid_grant', error_description: `bad request from ${config.clientSecret} code the-code` }, 400),
    );

    const err = await exchangeCode(config, fake.fn, 'the-code', 'the-verifier').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(OAuthError);
    expect((err as OAuthError).error).toBe('invalid_grant');
    expect((err as OAuthError).message).not.toContain(config.clientSecret);
    expect((err as OAuthError).message).not.toContain('the-code');
    expect((err as OAuthError).message).not.toContain('the-verifier');
  });

  it('does not let an untrusted error field smuggle text into the message', async () => {
    const fake = fakeFetch(() => json({ error: `leak ${config.clientSecret}` }, 400));

    const err = (await exchangeCode(config, fake.fn, 'c', 'v').catch((e: unknown) => e)) as OAuthError;

    expect(err).toBeInstanceOf(OAuthError);
    expect(err.message).not.toContain(config.clientSecret);
    expect(err.error).not.toContain(config.clientSecret);
  });

  it('throws OAuthError on a non-JSON error body', async () => {
    const fake = fakeFetch(() => new Response('<html>oops</html>', { status: 500 }));

    await expect(exchangeCode(config, fake.fn, 'c', 'v')).rejects.toBeInstanceOf(OAuthError);
  });

  it('throws OAuthError on a 2xx body without a token pair', async () => {
    const fake = fakeFetch(() => json({ access_token: 'AT' }));

    await expect(exchangeCode(config, fake.fn, 'c', 'v')).rejects.toBeInstanceOf(OAuthError);
  });
});
