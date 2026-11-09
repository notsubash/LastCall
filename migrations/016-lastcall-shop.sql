-- The demo shop is Lastcall's own now: two toggleable items take Lastcall names. Their old URLs answer 301.
UPDATE demo_items SET id = 'lastcall-cap' WHERE id = 'tidewater-cap';
UPDATE demo_items SET id = 'lastcall-live' WHERE id = 'harbour-gig';
