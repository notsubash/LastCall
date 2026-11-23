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
  /** Bare host of the demo shop, lowercased. */
  shopHost: string;
  /** The Buffer account ID allowed on /operator. Unset: every operator route 404s. */
  operatorAccountId: string | undefined;
  /** Resend API key and sender. Both or neither; unset, emails stay queued (local dev). Never logged. */
  resendApiKey: string | undefined;
  emailFrom: string | undefined;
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
  const shopHost = required('SHOP_HOST').toLowerCase();
  const operatorAccountId = env.OPERATOR_BUFFER_ACCOUNT_ID?.trim() || undefined;
  const resendApiKey = env.RESEND_API_KEY?.trim() || undefined;
  const emailFrom = env.EMAIL_FROM?.trim() || undefined;
  if ((resendApiKey === undefined) !== (emailFrom === undefined)) {
    errors.push('RESEND_API_KEY and EMAIL_FROM must be set together');
  }

  if (redirectUri && !redirectUri.startsWith('https://')) {
    errors.push('REDIRECT_URI must start with https://');
  }

  if (sessionSecret && sessionSecret.length < 32) {
    errors.push('SESSION_SECRET must be at least 32 characters');
  }

  if (shopHost && !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(shopHost)) {
    errors.push('SHOP_HOST must be a bare host (no scheme, port or path)');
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

  return {
    clientId,
    clientSecret,
    redirectUri,
    appBaseUrl,
    port,
    sessionSecret,
    tokenKey,
    databasePath,
    shopHost,
    operatorAccountId,
    resendApiKey,
    emailFrom,
  };
}

/** Query params dropped from match keys. `utm_*` is matched by prefix in core/url/links.ts. */
export const TRACKING_PARAMS = ['fbclid', 'gclid', 'mc_cid', 'mc_eid', 'igshid'];

/** Normal re-check cadence for an indexed link (W2.4). */
export const CHECK_EVERY_MINUTES = 15;
/** FR-D4 pre-flight: a post due within this many minutes has its links checked every 5 minutes. */
export const PREFLIGHT_WINDOW_MINUTES = 20;
/** Spec §11 Cost: checks per user per UTC day. Past it, a user's links wait for the next day. */
export const CHECKS_PER_USER_PER_DAY = 2000;

/** Link shorteners resolved through the polite fetcher before routing (FR-C2). Matched like walled hosts. */
export const SHORTENER_HOSTS = ['bit.ly', 'buff.ly', 't.co', 'tinyurl.com', 'ow.ly', 'rebrand.ly', 'is.gd', 'cutt.ly', 'shorturl.at', 'tiny.cc'];

/** Hosts Lastcall can't check. A host matches when it equals an entry or ends with `.` + entry. */
export const WALLED_HOSTS = [
  'etsy.com',
  'etsy.me',
  'ebay.com',
  'ebay.co.uk',
  'ebay.de',
  'ebay.com.au',
  'ebay.ca',
  'walmart.com',
  'depop.com',
  'payhip.com',
  'ko-fi.com',
  'redbubble.com',
  'stan.store',
  'facebook.com',
  'fb.com',
  'fb.me',
  'instagram.com',
  'linkedin.com',
  'lnkd.in',
  'amazon.com',
  'amazon.co.uk',
  'amazon.de',
  'amazon.ca',
  'amazon.com.au',
  'amazon.fr',
  'amazon.it',
  'amazon.es',
  'amazon.co.jp',
  'amazon.in',
  'amzn.to',
  'amzn.eu',
  'a.co',
];
