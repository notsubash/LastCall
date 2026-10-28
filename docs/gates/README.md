# Gate reports

The `phase-gate-auditor` agent writes `G<N>.md` here: one row per acceptance criterion, with PASS / FAIL / UNVERIFIED and its evidence, then the gate verdict.

Manual checks (rehearsals, real-API runs, DNS, the consent screen) go in the matching `G<N>.md` under a "Manual evidence" heading, each with a date and what was seen, so the auditor can verify them.
