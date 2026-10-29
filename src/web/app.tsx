import { Hono } from 'hono';

// Placeholders until Task 2 defines Config and Database.
export type AppDeps = {
  config: unknown;
  db: unknown;
  fetch: typeof fetch;
  now: () => Date;
};

export function createApp(_deps: AppDeps): Hono {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true }));
  return app;
}
