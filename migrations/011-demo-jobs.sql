-- Demo jobs get a state too (open or closed), for the end-to-end script; public toggles come with the judge path.
CREATE TABLE demo_items_v1 (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_stock', 'sold_out', 'open', 'closed')),
  updated_at TEXT NOT NULL
);
INSERT INTO demo_items_v1 (id, kind, state, updated_at) SELECT id, kind, state, updated_at FROM demo_items;
DROP TABLE demo_items;
ALTER TABLE demo_items_v1 RENAME TO demo_items;
INSERT INTO demo_items (id, kind, state, updated_at) VALUES ('barista', 'job', 'open', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
