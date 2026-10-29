import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import type { Config } from '../config';

export type AppDeps = {
  config: Config;
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
};

export function createApp(_deps: AppDeps): Hono {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true }));
  return app;
}
