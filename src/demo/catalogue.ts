// The demo shop's fixed catalogue (FR-I1). Every state is set here in code, except the items with a demo_items row
// (lastcall-tee, lastcall-cap, lastcall-live, barista), whose state the public toggles set.

type Variant = { id: number; name: string; sku: string; available: boolean };
export type Product = { id: number; title: string; variants: Variant[] };

export const HOODIE_SMALL_VARIANT_ID = 9100011;

export const PRODUCTS: Record<string, Product> = {
  'lastcall-tee': { id: 9000001, title: 'Lastcall Tee', variants: [{ id: 9100001, name: 'One size', sku: 'LC-TEE', available: true }] },
  'sold-out-tee': { id: 9000002, title: 'Sold Out Tee', variants: [{ id: 9100002, name: 'One size', sku: 'SO-TEE', available: false }] },
  'two-tone-hoodie': {
    id: 9000003,
    title: 'Two-Tone Hoodie',
    variants: [
      { id: HOODIE_SMALL_VARIANT_ID, name: 'S', sku: 'TT-HOODIE-S', available: false },
      { id: 9100012, name: 'M', sku: 'TT-HOODIE-M', available: true },
      { id: 9100013, name: 'L', sku: 'TT-HOODIE-L', available: true },
    ],
  },
  'night-shift-tee': { id: 9000004, title: 'Night Shift Tee', variants: [{ id: 9100004, name: 'One size', sku: 'NS-TEE', available: true }] },
  'lastcall-cap': { id: 9000005, title: 'Lastcall Cap', variants: [{ id: 9100005, name: 'One size', sku: 'LC-CAP', available: true }] },
};

/** Old handle → new handle. The old URL answers 301. The shop's earlier names stay reachable for old sample posts. */
export const RENAMED: Record<string, string> = { 'old-name-tee': 'night-shift-tee', 'harbour-tee': 'night-shift-tee', 'tidewater-cap': 'lastcall-cap' };
/** Old event slug → new slug, answered 301 the same way. */
export const RENAMED_EVENTS: Record<string, string> = { 'harbour-gig': 'lastcall-live' };

export const EVENTS: Record<string, { name: string; status: 'EventScheduled' | 'EventCancelled'; offer?: 'InStock' | 'SoldOut' }> = {
  'lastcall-live': { name: 'Lastcall Live', status: 'EventScheduled', offer: 'InStock' },
  'sold-out-gig': { name: 'Sold Out Gig', status: 'EventScheduled', offer: 'SoldOut' },
  'cancelled-meetup': { name: 'Lastcall Meetup', status: 'EventCancelled' },
};

/** `openDays` sets validThrough relative to now: negative means the job has closed. */
export const JOBS: Record<string, { id: number; title: string; openDays: number }> = {
  barista: { id: 7000001, title: 'Barista', openDays: 30 },
  'night-manager': { id: 7000002, title: 'Night Manager', openDays: -1 },
};
