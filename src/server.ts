import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import { createApp, type AppDeps } from './web/app';

// Until Task 2 adds config loading, read process.env directly.
const baseUrl = process.env.APP_BASE_URL ?? '';
const port = Number(process.env.PORT ?? 3443);

const app = createApp({ config: {}, db: undefined, fetch, now: () => new Date() } satisfies AppDeps);

// Local dev needs HTTPS for the OAuth redirect URI; on Railway TLS ends at the edge.
const tls = baseUrl.startsWith('https://localhost')
  ? {
      createServer,
      serverOptions: {
        key: readFileSync('certs/localhost.key'),
        cert: readFileSync('certs/localhost.crt'),
      },
    }
  : {};

serve({ fetch: app.fetch, port, ...tls }, (info) => {
  console.log(`Lastcall listening on port ${info.port}`);
});
