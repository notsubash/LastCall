import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import Database from 'better-sqlite3';
import { loadConfig } from './config';
import { createApp } from './web/app';

const config = loadConfig(process.env);

// Stand-in until Task 4's openDb: an empty in-memory database, so nothing is written to disk yet.
const db = new Database(':memory:');

const app = createApp({ config, db, fetch, now: () => new Date() });

// Local dev needs HTTPS for the OAuth redirect URI; on Railway TLS ends at the edge.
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
