-- TS-9: refreshes per grant per UTC day; more than 30 raises an operator alert.
ALTER TABLE grants ADD COLUMN refreshes_today INTEGER NOT NULL DEFAULT 0;
ALTER TABLE grants ADD COLUMN refreshes_day TEXT;
