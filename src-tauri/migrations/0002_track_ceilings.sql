-- Milestone 2: placement. A track may be moved lower than placed, never higher,
-- so each track keeps a ceiling (raised by placement and passed gates).
ALTER TABLE profile ADD COLUMN track_ceilings TEXT NOT NULL DEFAULT '{}';
-- JSON { track: { rung, method: "test" | "estimated", asked, correct, at } }
ALTER TABLE profile ADD COLUMN placement TEXT NOT NULL DEFAULT '{}';
