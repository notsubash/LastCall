import { describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from './app';

describe('GET /health', () => {
  it('returns 200 and { ok: true }', async () => {
    const app = createApp({} as AppDeps);

    const res = await app.request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
