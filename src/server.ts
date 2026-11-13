import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import { autoHoldAllowed } from './actions/harnessGate';
import { runAutoActions } from './actions/autoActions';
import { reconcile } from './actions/holdEngine';
import { createTokenOwner } from './auth/tokenOwner';
import { checkDueLinks } from './scheduler/checkJob';
import { checkDueCards } from './scheduler/cardJob';
import { checkDueMedia } from './scheduler/mediaJob';
import { loadConfig } from './config';
import { makeShopLinksDue } from './db/checks';
import { openDb } from './db/db';
import { demoPath, resetDemo } from './demo/toggles';
import { checkerUserAgent, createFetcher, publicOnlyFetch, withLocalShop } from './fetcher/fetcher';
import { startScheduler } from './scheduler/tick';
import { resendMailer } from './notify/mailer';
import { sendChat, sendDigests, sendPending } from './notify/outbox';
import { open } from './auth/seal';
import { adoptLegacyWebhooks } from './db/rules';
import { webhookKind } from './notify/webhook';
import { createApp } from './web/app';

const config = loadConfig(process.env);

const db = openDb(config.databasePath);

const now = () => new Date();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// One token owner per process; the owner ID names this process in a grant's refresh lease.
const tokens = createTokenOwner({ db, fetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: randomUUID() });

// Link checks fetch the linked sites only, never Buffer.
// Locally the demo shop is this process on a .localhost name, which the fetcher would refuse: it's asked in process.
let app: ReturnType<typeof createApp>;
const fetchPage = withLocalShop(createFetcher({ fetch: publicOnlyFetch(), now, sleep, userAgent: checkerUserAgent(config.appBaseUrl), uncachedHost: config.shopHost }), config.shopHost, (url) =>
  app.request(url, { headers: { host: config.shopHost } }),
);

const gate = () => autoHoldAllowed('harness/reports');
app = createApp({ config, db, fetch, now, tokens, sleep, fetchPage, autoHoldAllowed: gate });

// Without a Resend key and sender (local dev), emails stay queued in `notifications`.
const mailer = config.resendApiKey && config.emailFrom ? resendMailer({ apiKey: config.resendApiKey, from: config.emailFrom, fetch }) : undefined;
if (!mailer) console.log('Email disabled: RESEND_API_KEY and EMAIL_FROM are not set');

// Local dev needs HTTPS for the OAuth redirect URI; in production Caddy terminates TLS in front of it.
const tls = config.appBaseUrl.startsWith('https://localhost')
  ? {
      createServer,
      serverOptions: {
        key: readFileSync('certs/localhost.key'),
        cert: readFileSync('certs/localhost.crt'),
      },
    }
  : {};

serve({ fetch: app.fetch, port: config.port, ...tls }, (info) => {
  console.log(`Lastcall listening on port ${info.port}`);
});

const holdDeps = { db, gateway: { db, fetch, now, tokens, sleep }, now };

// A write interrupted by the last shutdown is resolved before anything else writes (reconcile never throws).
await reconcile(holdDeps, { olderThanMs: 0 });

// Scheduled syncs, link checks, reconcile and housekeeping, in this process only (there is exactly one app container).
// Team alerts (ADR-0012): a webhook saved when only one service could be connected moves to its service, once
adoptLegacyWebhooks(
  db,
  (sealed) => {
    try {
      return webhookKind(open(sealed, config.tokenKey));
    } catch {
      return undefined;
    }
  },
  now(),
);

startScheduler({
  ...holdDeps,
  checkDueLinks: async () => {
    await checkDueLinks({ db, fetchPage, now });
  },
  checkMedia: async () => {
    await checkDueMedia({ db, fetchPage, now });
  },
  checkCards: async () => {
    await checkDueCards({ db, fetchPage, now });
  },
  autoActions: () => runAutoActions({ ...holdDeps, autoHoldAllowed: gate }),
  reconcile: async () => {
    await reconcile(holdDeps, { olderThanMs: 60_000 });
  },
  resetDemo: () => {
    for (const id of resetDemo(db, now())) makeShopLinksDue(db, config.shopHost, demoPath(id), now());
  },
  // Emails when Resend is configured; chat alerts (ADR-0012) whenever a user has set a webhook
  sendEmails: async () => {
    if (mailer) {
      await sendPending({ db, mailer, appBaseUrl: config.appBaseUrl, now });
      await sendDigests({ db, mailer, appBaseUrl: config.appBaseUrl, now });
    }
    await sendChat({ db, fetch, tokenKey: config.tokenKey, appBaseUrl: config.appBaseUrl, now });
  },
});
