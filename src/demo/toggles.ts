import type { Database } from 'better-sqlite3';

// Public demo toggles (FR-I1, L18): the four items whose state anyone may set, a per-IP rate limit and the hourly
// reset. A toggle writes demo_items only; never posts, holds or rules.

/** Each toggleable item: its shop page and the states it can take. The first state is the default. */
export const TOGGLES: Record<string, { path: string; states: string[] }> = {
  'lastcall-tee': { path: '/products/lastcall-tee', states: ['in_stock', 'sold_out'] },
  'lastcall-live': { path: '/events/lastcall-live', states: ['on_sale', 'sold_out', 'cancelled'] },
  barista: { path: '/jobs/barista', states: ['open', 'closed'] },
  'lastcall-cap': { path: '/products/lastcall-cap', states: ['live', 'deleted'] },
};

export const STATE_LABEL: Record<string, string> = {
  in_stock: 'In stock',
  sold_out: 'Sold out',
  on_sale: 'On sale',
  cancelled: 'Cancelled',
  open: 'Open',
  closed: 'Closed',
  live: 'Live',
  deleted: 'Deleted',
};

/** Sets a toggleable item's state. True when the state changed. Throws for an item or state not in TOGGLES. */
export function setDemoState(db: Database, id: string, state: string, now: Date): boolean {
  if (!TOGGLES[id]?.states.includes(state)) throw new Error(`Not a demo toggle: ${id} → ${state}`);
  return db.prepare('UPDATE demo_items SET state = ?, updated_at = ? WHERE id = ? AND state <> ?').run(state, now.toISOString(), id, state).changes > 0;
}

/** Puts every item back to its default state. Returns the IDs that changed. */
export function resetDemo(db: Database, now: Date): string[] {
  const rows = db
    .prepare('UPDATE demo_items SET state = default_state, updated_at = ? WHERE state <> default_state RETURNING id')
    .all(now.toISOString()) as { id: string }[];
  return rows.map((r) => r.id);
}

/** A sliding one-minute window per IP. Returns allow(ip): true when this toggle may go ahead. */
export function createToggleLimiter(now: () => Date, perMinute = 10): (ip: string) => boolean {
  // shortcut: in memory, fine with one app container; move to SQLite if there's ever a second.
  const seen = new Map<string, number[]>();
  return (ip) => {
    const at = now().getTime();
    const recent = (seen.get(ip) ?? []).filter((t) => at - t < 60_000);
    if (recent.length >= perMinute) {
      seen.set(ip, recent);
      return false;
    }
    recent.push(at);
    seen.set(ip, recent);
    for (const [key, times] of seen) if (times.every((t) => at - t >= 60_000)) seen.delete(key);
    return true;
  };
}
