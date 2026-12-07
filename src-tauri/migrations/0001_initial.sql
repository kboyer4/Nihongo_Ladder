-- Nihongo Ladder progress database, version 1.
-- Content lives in read-only JSON packs; these tables join to it only by stable item ids.
-- Times are Unix milliseconds (UTC).

CREATE TABLE profile (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  -- JSON object: { "kanji": 2, "vocabulary": 6, ... } one rung per placed skill track
  track_rungs     TEXT    NOT NULL DEFAULT '{}',
  daily_minutes   INTEGER NOT NULL DEFAULT 30 CHECK (daily_minutes IN (15, 30, 60)),
  online_mode     INTEGER NOT NULL DEFAULT 0 CHECK (online_mode IN (0, 1)),
  -- JSON object of other settings (romaji display, furigana, playback speed, ...)
  settings        TEXT    NOT NULL DEFAULT '{}',
  schema_version  INTEGER NOT NULL,
  placed          INTEGER NOT NULL DEFAULT 0 CHECK (placed IN (0, 1)),
  created_at      INTEGER NOT NULL
);

CREATE TABLE cards (
  id              TEXT    PRIMARY KEY,           -- "<itemId>:<cardType>"
  item_id         TEXT    NOT NULL,
  card_type       TEXT    NOT NULL,
  -- FSRS state
  due             INTEGER NOT NULL,
  stability       REAL    NOT NULL DEFAULT 0,
  difficulty      REAL    NOT NULL DEFAULT 0,
  elapsed_days    INTEGER NOT NULL DEFAULT 0,
  scheduled_days  INTEGER NOT NULL DEFAULT 0,
  learning_steps  INTEGER NOT NULL DEFAULT 0,
  reps            INTEGER NOT NULL DEFAULT 0,
  lapses          INTEGER NOT NULL DEFAULT 0,
  state           INTEGER NOT NULL DEFAULT 0,    -- 0 new, 1 learning, 2 review, 3 relearning
  last_review     INTEGER,
  origin          TEXT    NOT NULL CHECK (origin IN ('taught', 'verify')),
  suspended       INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0, 1)),
  leech           INTEGER NOT NULL DEFAULT 0 CHECK (leech IN (0, 1)),
  created_at      INTEGER NOT NULL,
  UNIQUE (item_id, card_type)
);
CREATE INDEX cards_due ON cards (suspended, due);
CREATE INDEX cards_item ON cards (item_id);

CREATE TABLE review_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id         TEXT    NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
  rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),  -- Again, Hard, Good, Easy
  answer          TEXT,
  correct         INTEGER NOT NULL CHECK (correct IN (0, 1)),
  elapsed_ms      INTEGER NOT NULL,
  -- FSRS state before this review, so a review can be undone or the optimizer rerun
  state_before    INTEGER NOT NULL,
  due_before      INTEGER NOT NULL,
  stability_before  REAL NOT NULL,
  difficulty_before REAL NOT NULL,
  reviewed_at     INTEGER NOT NULL
);
CREATE INDEX review_log_card ON review_log (card_id, reviewed_at);
CREATE INDEX review_log_time ON review_log (reviewed_at);

CREATE TABLE lesson_progress (
  lesson_id       TEXT    PRIMARY KEY,
  status          TEXT    NOT NULL CHECK (status IN ('started', 'completed')),
  completed_at    INTEGER
);

CREATE TABLE test_attempts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id         TEXT    NOT NULL,
  track           TEXT,
  scores_by_skill TEXT    NOT NULL,              -- JSON { skill: 0..1 }
  cefr_band       TEXT,
  passed          INTEGER NOT NULL CHECK (passed IN (0, 1)),
  taken_at        INTEGER NOT NULL
);
CREATE INDEX test_attempts_test ON test_attempts (test_id, taken_at);

CREATE TABLE journal (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  text            TEXT    NOT NULL,
  corrected_text  TEXT,
  corrections     TEXT    NOT NULL DEFAULT '[]', -- JSON list
  created_at      INTEGER NOT NULL
);

CREATE TABLE tutor_chats (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  mode            TEXT    NOT NULL CHECK (mode IN ('free-talk', 'role-play', 'correct-writing', 'ask', 'voice')),
  engine          TEXT    NOT NULL CHECK (engine IN ('local', 'claude')),
  messages        TEXT    NOT NULL DEFAULT '[]', -- JSON list
  created_at      INTEGER NOT NULL
);

CREATE TABLE recordings (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  sentence_id     TEXT,
  file_path       TEXT    NOT NULL,              -- relative to the data folder
  pitch_curve     TEXT,                          -- JSON list of Hz samples
  starred         INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1)),
  created_at      INTEGER NOT NULL
);
