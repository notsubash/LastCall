import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';

// Public demo toggles (FR-I1, L18): the four items whose state anyone may set, a per-IP rate limit and the hourly
// reset. A toggle writes demo_items only; never posts, holds or rules.
//
// Personal copies: each user's sample posts link their own copy of an item, `<item>~<code>` (path `/products/
// lastcall-tee~k7f3q2`), so one visitor's toggle never holds another's sample. A copy is at its item's default until
// it's changed (a row appears then), and returns to it after a day without changes. The plain items stay the shared
// public showcase, reset every hour.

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

const COPY = /^([a-z0-9-]+)~([a-z0-9]{6})$/;
const COPY_IDLE_MS = 86_400_000;

/** The item an ID names (its own ID for a shared item), and the copy code, if any. */
const split = (id: string): { base: string; code?: string } => {
  const m = COPY.exec(id);
  return m ? { base: m[1]!, code: m[2]! } : { base: id };
};

/** True for a toggleable item or a well-formed copy of one. */
export const isDemoItem = (id: string): boolean => TOGGLES[split(id).base] !== undefined;

/** A user's copy code: stable, 6 lowercase letters or digits, unguessable without the server's secret. */
export function copyCode(secret: string, userId: number): string {
  const digest = createHash('sha256').update(`demo-copy:${secret}:${userId}`).digest();
  return [...digest.subarray(0, 6)].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
}

/** The shop path of an item or copy: the item's path, with the copy's `~code`. */
export function demoPath(id: string): string {
  const { base, code } = split(id);
  return `${TOGGLES[base]!.path}${code ? `~${code}` : ''}`;
}

/** An item's or copy's state now; a copy with no row is at its item's default. Undefined for anything else. */
export function demoState(db: Database, id: string): string | undefined {
  const row = db.prepare('SELECT state FROM demo_items WHERE id = ?').get(id) as { state: string } | undefined;
  if (row || !isDemoItem(id)) return row?.state;
  return TOGGLES[split(id).base]!.states[0];
}

/** Sets an item's or copy's state. True when the state changed. Throws for an item or state not in TOGGLES. */
export function setDemoState(db: Database, id: string, state: string, now: Date): boolean {
  const { base, code } = split(id);
  if (!TOGGLES[base]?.states.includes(state)) throw new Error(`Not a demo toggle: ${id} → ${state}`);
  if (code && demoState(db, id) === state) return false;
  if (code) {
    return (
      db
        .prepare(
          `INSERT INTO demo_items (id, kind, state, default_state, updated_at) SELECT ?, kind, ?, default_state, ? FROM demo_items WHERE id = ?
           ON CONFLICT (id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
        )
        .run(id, state, now.toISOString(), base).changes > 0
    );
  }
  return db.prepare('UPDATE demo_items SET state = ?, updated_at = ? WHERE id = ? AND state <> ?').run(state, now.toISOString(), id, state).changes > 0;
}

/**
 * The hourly reset: every shared item back to its default, and every copy left alone for a day dropped (back to its
 * default). Returns the IDs whose state changed, so the posts linking them are checked again.
 */
export function resetDemo(db: Database, now: Date): string[] {
  return db.transaction(() => {
    const shared = db
      .prepare("UPDATE demo_items SET state = default_state, updated_at = ? WHERE id NOT LIKE '%~%' AND state <> default_state RETURNING id")
      .all(now.toISOString()) as { id: string }[];
    const idle = db
      .prepare("DELETE FROM demo_items WHERE id LIKE '%~%' AND updated_at < ? RETURNING id, state, default_state")
      .all(new Date(now.getTime() - COPY_IDLE_MS).toISOString()) as { id: string; state: string; default_state: string }[];
    return [...shared.map((r) => r.id), ...idle.filter((r) => r.state !== r.default_state).map((r) => r.id)];
  })();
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
