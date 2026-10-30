import type { Config } from '../config';
import type { TokenPair } from '../db/accounts';

// Buffer OAuth 2.0 authorization-code flow with PKCE (FR-A1). See docs/reference/buffer-api.md, "Auth".

const AUTHORIZE_URL = 'https://auth.buffer.com/auth';
const TOKEN_URL = 'https://auth.buffer.com/token';

export const SCOPES = 'account:read posts:read posts:write offline_access';

/** An OAuth error code is a short token; anything else is replaced so untrusted text never reaches a message. */
const ERROR_CODE = /^[a-z0-9_]{1,64}$/i;

/** The token endpoint refused or answered badly. Carries only the OAuth `error` code, never the body. */
export class OAuthError extends Error {
  override name = 'OAuthError';
  constructor(readonly error: string) {
    super(`Buffer token endpoint error: ${error}`);
  }
}

export function authorizeUrl(config: Pick<Config, 'clientId' | 'redirectUri'>, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
  });
  return `${AUTHORIZE_URL}?${params}`;
}

export async function exchangeCode(
  config: Pick<Config, 'clientId' | 'clientSecret' | 'redirectUri'>,
  fetch: typeof globalThis.fetch,
  code: string,
  verifier: string,
): Promise<TokenPair> {
  return postToken(fetch, {
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.redirectUri,
    code_verifier: verifier,
  });
}

/** Spends `refreshToken` for a new pair. Only the token owner may call this (TS-1). */
export async function refreshTokens(
  config: Pick<Config, 'clientId' | 'clientSecret'>,
  fetch: typeof globalThis.fetch,
  refreshToken: string,
): Promise<TokenPair> {
  return postToken(fetch, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
}

async function postToken(fetch: typeof globalThis.fetch, form: Record<string, string>): Promise<TokenPair> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(10_000),
  });

  const body = (await res.json().catch(() => undefined)) as Record<string, unknown> | undefined;

  if (!res.ok) {
    const error = body?.error;
    throw new OAuthError(typeof error === 'string' && ERROR_CODE.test(error) ? error : `http_${res.status}`);
  }

  const { access_token, refresh_token, expires_in } = body ?? {};
  if (
    typeof access_token !== 'string' ||
    access_token === '' ||
    typeof refresh_token !== 'string' ||
    refresh_token === '' ||
    typeof expires_in !== 'number' ||
    !(expires_in > 0)
  ) {
    throw new OAuthError('invalid_token_response');
  }
  return { access_token, refresh_token, expires_in };
}
