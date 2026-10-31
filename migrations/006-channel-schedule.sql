-- The channel's Buffer posting schedule (JSON ScheduleDay[]), for restores at the next free slot (W3.4).
ALTER TABLE channels ADD COLUMN posting_schedule TEXT;
