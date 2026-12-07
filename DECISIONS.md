# Decisions log

Choices not covered by the build prompt (CLAUDE.md), newest at the bottom of each section,
plus a short demo note per milestone.

## Open questions for Kyle

These were open in the build prompt. Defaults are in place until Kyle answers.

- [ ] **Computer specs (GPU and RAM)** — decides which local model Sensei runs (needed by Milestone 8).
- [ ] **Default daily study time: 15, 30 or 60 minutes?** — default 30 (`tuning.session.defaultDailyMinutes`); changeable in Settings.
- [ ] **Any goal date, such as a JLPT sitting?**
- [ ] **Any Ladder English screens or reports to copy exactly?** — the prompt asks for these here before Milestone 1. None received yet; Milestone 1 contains no screens that would need to match (only the ladder overview, settings and sources), so work continued. They should be recorded here before the Milestone 2 ladder/profile/report screens are built.

## Milestone 1 — skeleton and data

### D-001 Progress database through rusqlite in Rust commands, not tauri-plugin-sql
The data model section names tauri-plugin-sql. The database instead lives behind typed Rust
commands using `rusqlite` (bundled SQLite), with SQL migration files still in
`src-tauri/migrations/`. Reasons:
- Architecture rule 6 needs a snapshot before every migration. tauri-plugin-sql runs its
  migrations itself with no hook to copy the file first; doing it in Rust is one function
  (`VACUUM INTO`) tested with `cargo test`.
- The webview gets no SQL access at all (no `sql:` permissions), which keeps the capability
  allowlist to `core:default` and makes the offline guarantee easier to check.
- A database written by a newer app version is refused untouched instead of guessed at.
Schema version = SQLite `user_version`, mirrored in `profile.schema_version`.

### D-002 Table names in snake_case
`reviewLog` → `review_log`, `lessonProgress` → `lesson_progress`, `testAttempts` →
`test_attempts`, `tutorChats` → `tutor_chats`; columns likewise. The front end sees camelCase
through serde. Times are Unix milliseconds.

### D-003 Dictionary data straight from EDRDG, not jmdict-simplified releases
`scripts/import-dict.ts` parses the original `JMdict_e.gz` and `kanjidic2.xml.gz` from
edrdg.org (same data and licence; jmdict-simplified is only a JSON conversion of it). This
removes a dependency on GitHub release assets and lets the import keep exactly the fields we
use. SKIP codes are never read, as the prompt requires.

### D-004 Pitch accent from Kanjium (CC BY-SA 4.0)
Content rule 1 needs a pitch accent on every word, and none of the listed sources has pitch
data. Kanjium's `accents.txt` (CC BY-SA 4.0, derived from EDRDG data) gives downstep positions
for ~124k word/reading pairs; 20,718 of the 22,680 imported common words get a value. It is
listed in `SOURCES.json` and on the Sources screen. Words without data will need a pitch
written and checked during content generation (Milestone 4). **Kyle: please confirm this source
is acceptable.**

### D-005 What the trimmed dictionary keeps
- `content/dict/kanji.json`: the 2,136 jōyō kanji (KANJIDIC2 grades 1–8): meanings, on/kun
  readings, stroke count, grade, newspaper frequency, classical radical, top-level components
  from KanjiVG. Sorted by frequency.
- `content/dict/words.json`: JMdict entries marked common (news1, ichi1, spec1, spec2, gai1):
  up to 3 kanji forms and readings (rare/obsolete/search-only forms dropped), up to 4 senses of
  up to 4 glosses, pitch downsteps, nf frequency band. 22,680 entries, ~4 MB.
- `content/dict/strokes.json`: KanjiVG path data for the jōyō kanji and all kana (2,313
  characters), coordinates rounded to 2 decimals, viewBox 0 0 109 109.
- `content/dict/tags.json`: JMdict tag codes → descriptions.
These are reference data for content generation and lookups; curriculum items live in the
rung packs and point at JMdict ids.

### D-006 Content pack shape
- One pack per rung at `content/rung-NN/pack.json`; `schemaVersion` (schema) and `packVersion`
  (semver of the content).
- Ids are prefixed by kind (`kana-`, `kanji-`, `word-`, `grammar-`, `sent-`, `note-`, `ex-`,
  `test-`, `lesson-`, `cando-`) so a reference can never point at the wrong kind of thing.
  Kana and kanji ids use the hex code point (`kana-3042`, `kanji-65e5`); words use the JMdict
  id where there is one.
- The prompt's `Rung.gateTestId` became `gateTestIds`, one per skill track, because gates are
  per track ("Each track's rung ends with a gate test").
- Rungs carry their CEFR can-do statements (`rung.canDo`), since every rung writes them per skill.
- `JapanNote.claims` (`general | law | rules | statistics`) decides whether a source URL and
  as-of date are required. Law-track cards may not be `general`. History cards must have
  `timelineYear`. Contested topics use `perspectives` (at least two, each with a source).
- `Exercise.explanation` holds the reason and rule shown with a wrong answer (Learning rule 5).
- Sentences, words and grammar carry `marks` for dialect, slang and gendered speech (Content rule 3).
- The loader validates each pack, then the set (unique ids, every reference resolves). A pack
  with errors is refused, and so is any pack whose references only resolve into a refused
  pack; the others still load, and the home screen lists every refusal with its path.
- Missing audio files are a warning until audio generation exists (Milestone 4); then
  `npm run validate:content -- --strict` turns them into errors.

### D-007 Offline enforcement
- Capabilities: `core:default` only. No HTTP, shell, fs or updater plugins.
- CSP: `default-src 'self'`, `connect-src 'self' ipc: http://ipc.localhost`; no remote fonts
  (system Noto CJK fonts; the PKGBUILD depends on `noto-fonts-cjk`).
- `tests/offline.test.ts` checks code, config and dependencies statically and runs the built UI
  in Chromium, failing on any request that leaves the local origin.
- Milestone 8 adds the real network test with Online mode on and off.

### D-008 Packaging
- `PKGBUILD` at the repo root builds from the checkout (`makepkg -si`): `npm ci`,
  `validate:content` as `check()`, `tauri build --no-bundle`, then installs the binary, a
  `.desktop` file and hicolor icons. Network is needed only while building.
- AppImage: `npm run appimage` (Tauri bundler), as the spare.
- App identifier `app.nihongoladder.desktop`; data folder is fixed to
  `~/.local/share/nihongo-ladder/` (overridable with `NIHONGO_LADDER_DATA_DIR` for tests).

### D-009 Default daily minutes
30 minutes until Kyle answers the open question. The database restricts it to 15, 30 or 60.

### D-010 Milestone numbering for the Sensei benchmark
The tutor table says local models are benchmarked "in Milestone 7", but the build order puts
Sensei in Milestone 8 (7 is speaking and listening). The benchmark happens in Milestone 8.

### Milestone 1 demo note
- `npm run test:all` runs typecheck, Vitest (schema, loader, kana helpers, dictionary parsers,
  ladder helpers, offline checks including a headless run of the built UI) and Rust tests
  (fresh DB, reopen, snapshot before migration, refusing a newer DB, profile validation).
- A malformed pack is refused with a message naming the file, the JSON path and the problem,
  e.g. `content/rung-02/pack.json → words[0].pitchPattern.type: drop 2 on 3 morae is nakadaka, not heiban`,
  shown on the home screen; the other packs still load.
- Home shows seven track ladders and the overall rung (lowest track); Settings sets the daily
  length and shows the data folder, DB version and last snapshot; Sources lists every dataset
  with its licence and version.
- Verified here (Ubuntu cloud container with webkit2gtk-4.1): `tauri build --no-bundle`
  compiles, and the release binary launched inside a network namespace with **no network
  interfaces at all** opens to the home screen and creates `progress.sqlite3` in its data folder.
- **Not yet verified: `makepkg -si` on Kyle's Manjaro machine** — this container is not Arch,
  so that acceptance check is Kyle's to run (`makepkg -si` in the repo root).
