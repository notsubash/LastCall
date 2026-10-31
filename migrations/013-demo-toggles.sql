-- Public demo toggles (FR-I1): four items, each with the state the hourly reset returns it to.
CREATE TABLE demo_items_v2 (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_stock', 'sold_out', 'on_sale', 'cancelled', 'open', 'closed', 'live', 'deleted')),
  default_state TEXT NOT NULL CHECK (default_state IN ('in_stock', 'sold_out', 'on_sale', 'cancelled', 'open', 'closed', 'live', 'deleted')),
  updated_at TEXT NOT NULL
);
INSERT INTO demo_items_v2 (id, kind, state, default_state, updated_at)
  SELECT id, kind, state, CASE kind WHEN 'job' THEN 'open' ELSE 'in_stock' END, updated_at FROM demo_items;
DROP TABLE demo_items;
ALTER TABLE demo_items_v2 RENAME TO demo_items;
INSERT INTO demo_items (id, kind, state, default_state, updated_at) VALUES
  ('harbour-gig', 'event', 'on_sale', 'on_sale', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('tidewater-cap', 'product', 'live', 'live', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
