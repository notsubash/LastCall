import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import { loadConfig } from './config';
import { openDb } from './db/db';
import { createApp } from './web/app';

const config = loadConfig(process.env);

const db = openDb(config.databasePath);

const app = createApp({ config, db, fetch, now: () => new Date() });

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
