-- Milestone 3: daily sessions. Time studied for the weekly summary, and the plan each
-- session was built from (JSON) so a session can be resumed the same day.
CREATE TABLE study_sessions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at      INTEGER NOT NULL,
  ended_at        INTEGER,
  minutes_planned INTEGER NOT NULL CHECK (minutes_planned IN (15, 30, 60)),
  active_ms       INTEGER NOT NULL DEFAULT 0,
  plan            TEXT    NOT NULL DEFAULT '{}'
);
CREATE INDEX study_sessions_time ON study_sessions (started_at);
