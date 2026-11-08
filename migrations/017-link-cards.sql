-- ADR-0011: each link's card (title and preview image) and what its latest check found. Notify-only.
ALTER TABLE links ADD COLUMN card_problem TEXT; -- NULL when the last check found nothing wrong
ALTER TABLE links ADD COLUMN card_checked_at TEXT;
