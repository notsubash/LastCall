import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const SENTINEL = 's3cr3t-sentinel';

const validEnv = (): Record<string, string | undefined> => ({
  BUFFER_CLIENT_ID: 'client-id',
  BUFFER_CLIENT_SECRET: 'client-secret',
  REDIRECT_URI: 'https://localhost:3443/auth/callback',
  APP_BASE_URL: 'https://localhost:3443',
  SESSION_SECRET: 'x'.repeat(48),
  TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString('base64'),
  DATABASE_PATH: './data/lastcall.sqlite',
  SHOP_HOST: 'shop.example.com',
});

describe('loadConfig', () => {
  it.each([
    {
      name: 'missing BUFFER_CLIENT_SECRET',
      patch: { BUFFER_CLIENT_SECRET: undefined },
      message: 'BUFFER_CLIENT_SECRET',
      leaked: undefined,
    },
    {
      name: 'http REDIRECT_URI',
      patch: { REDIRECT_URI: `http://localhost/${SENTINEL}` },
      message: 'REDIRECT_URI must start with https://',
      leaked: SENTINEL,
    },
    {
      name: 'TOKEN_ENC_KEY of 31 bytes',
      patch: { TOKEN_ENC_KEY: Buffer.from(`${SENTINEL}${'k'.repeat(31 - SENTINEL.length)}`).toString('base64') },
      message: 'TOKEN_ENC_KEY must decode to 32 bytes',
      leaked: Buffer.from(`${SENTINEL}${'k'.repeat(31 - SENTINEL.length)}`).toString('base64'),
    },
    {
      name: 'short SESSION_SECRET',
      patch: { SESSION_SECRET: SENTINEL },
      message: 'SESSION_SECRET',
      leaked: SENTINEL,
    },
    {
      name: 'missing SHOP_HOST',
      patch: { SHOP_HOST: undefined },
      message: 'SHOP_HOST is required',
      leaked: undefined,
    },
    {
      name: 'SHOP_HOST with a scheme',
      patch: { SHOP_HOST: `https://${SENTINEL}.example.com` },
      message: 'SHOP_HOST must be a bare host',
      leaked: SENTINEL,
    },
    {
      name: 'SHOP_HOST with a port',
      patch: { SHOP_HOST: `${SENTINEL}.example.com:443` },
      message: 'SHOP_HOST must be a bare host',
      leaked: SENTINEL,
    },
    {
      name: 'non-numeric PORT',
      patch: { PORT: SENTINEL },
      message: 'PORT',
      leaked: SENTINEL,
    },
  ])('rejects $name without echoing the value', ({ patch, message, leaked }) => {
    const env = { ...validEnv(), ...patch };

    let thrown: unknown;
    try {
      loadConfig(env);
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Error);
    const text = (thrown as Error).message;
    expect(text).toContain(message);
    if (leaked !== undefined) expect(text).not.toContain(leaked);
  });

  it('lists every invalid variable in one error', () => {
    const env = { ...validEnv(), BUFFER_CLIENT_ID: undefined, DATABASE_PATH: '' };

    expect(() => loadConfig(env)).toThrow(/BUFFER_CLIENT_ID[\s\S]*DATABASE_PATH/);
  });

  it('builds a Config from a valid env, defaulting PORT to 3443', () => {
    const config = loadConfig(validEnv());

    expect(config.tokenKey.length).toBe(32);
    expect(config.port).toBe(3443);
    expect(config).toMatchObject({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://localhost:3443/auth/callback',
      appBaseUrl: 'https://localhost:3443',
      databasePath: './data/lastcall.sqlite',
      shopHost: 'shop.example.com',
      operatorAccountId: undefined,
    });
  });

  it('lowercases SHOP_HOST', () => {
    expect(loadConfig({ ...validEnv(), SHOP_HOST: 'Shop.Example.COM' }).shopHost).toBe('shop.example.com');
  });

  it.each([
    { value: undefined, expected: undefined },
    { value: '', expected: undefined },
    { value: 'acct-123', expected: 'acct-123' },
  ])('OPERATOR_BUFFER_ACCOUNT_ID=$value → operatorAccountId $expected', ({ value, expected }) => {
    expect(loadConfig({ ...validEnv(), OPERATOR_BUFFER_ACCOUNT_ID: value }).operatorAccountId).toBe(expected);
  });

  it('uses PORT when set', () => {
    expect(loadConfig({ ...validEnv(), PORT: '8080' }).port).toBe(8080);
  });
});

describe('loadConfig: email', () => {
  it('reads RESEND_API_KEY and EMAIL_FROM together', () => {
    const config = loadConfig({ ...validEnv(), RESEND_API_KEY: 're_key', EMAIL_FROM: 'Lastcall <notify@lastcall.example>' });
    expect(config).toMatchObject({ resendApiKey: 're_key', emailFrom: 'Lastcall <notify@lastcall.example>' });
  });

  it('leaves email off when both are unset', () => {
    expect(loadConfig(validEnv())).toMatchObject({ resendApiKey: undefined, emailFrom: undefined });
  });

  it('refuses one without the other, without echoing the key', () => {
    expect(() => loadConfig({ ...validEnv(), RESEND_API_KEY: SENTINEL })).toThrow('RESEND_API_KEY and EMAIL_FROM must be set together');
    expect(() => loadConfig({ ...validEnv(), RESEND_API_KEY: SENTINEL })).not.toThrow(SENTINEL);
  });
});
