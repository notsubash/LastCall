export type Config = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  appBaseUrl: string;
  port: number;
  sessionSecret: string;
  /** 32-byte AES-GCM key for tokens at rest. */
  tokenKey: Buffer;
  databasePath: string;
};

type Env = Record<string, string | undefined>;

/**
 * Reads and validates the env. Throws one Error naming every bad variable.
 * Error messages name variables only and never include a supplied value.
 */
export function loadConfig(env: Env): Config {
  const errors: string[] = [];

  const required = (key: string): string => {
    const value = env[key];
    if (value === undefined || value.trim() === '') {
      errors.push(`${key} is required`);
      return '';
    }
    return value;
  };

  const clientId = required('BUFFER_CLIENT_ID');
  const clientSecret = required('BUFFER_CLIENT_SECRET');
  const redirectUri = required('REDIRECT_URI');
  const appBaseUrl = required('APP_BASE_URL');
  const sessionSecret = required('SESSION_SECRET');
  const tokenKeyRaw = required('TOKEN_ENC_KEY');
  const databasePath = required('DATABASE_PATH');

  if (redirectUri && !redirectUri.startsWith('https://')) {
    errors.push('REDIRECT_URI must start with https://');
  }

  if (sessionSecret && sessionSecret.length < 32) {
    errors.push('SESSION_SECRET must be at least 32 characters');
  }

  const tokenKey = Buffer.from(tokenKeyRaw, 'base64');
  if (tokenKeyRaw && tokenKey.length !== 32) {
    errors.push('TOKEN_ENC_KEY must decode to 32 bytes (base64)');
  }

  const portRaw = env.PORT === undefined || env.PORT === '' ? '3443' : env.PORT;
  const port = /^\d+$/.test(portRaw) ? Number(portRaw) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer from 1 to 65535');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid config:\n- ${errors.join('\n- ')}`);
  }

  return { clientId, clientSecret, redirectUri, appBaseUrl, port, sessionSecret, tokenKey, databasePath };
}
