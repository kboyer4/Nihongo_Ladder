# Decisions log

Choices not covered by the build prompt (CLAUDE.md), newest at the bottom of each section,
plus a short demo note per milestone.

## Answers from Kyle (2026-12-07)

- **Hardware:** ThinkPad X395, AMD Ryzen 5 PRO 3500U (4 cores / 8 threads), 8 GiB RAM
  (5.7 GiB usable), integrated Radeon Vega 8, Manjaro KDE Plasma 6 on Wayland.
  Consequences, recorded now so later milestones plan for them:
  - Sensei (Milestone 8) runs on the CPU. ROCm does not support Vega 8, so treat GPU
    acceleration as a bonus (Ollama's Vulkan backend may help), not a requirement.
  - Models must fit beside the app in ~5.7 GiB: 3–4B parameters at 4-bit (~2.5–3 GiB). The
    benchmark tries Japanese-capable models of that size only, and measures tokens per second
    and Japanese quality on this CPU.
  - whisper.cpp (Milestone 7): kotoba-whisper v2.0 is a distilled large model; use a quantized
    build and short clips, and never run it while Ollama is generating. Benchmark it here too.
  - Wayland: test fcitx5 + Mozc input in the Tauri window early in Milestone 3.
- **Daily study time:** keep all three (15, 30, 60). Default 30; Settings and a quick switch on
  the home screen change it any day.
- **Goal date:** none. No exam countdown; mock exams stay optional.
- **Ladder English screens to copy:** none. Follow the CEFR-style reports as designed.
- **Kanjium** (D-004) confirmed as the pitch accent source.
- **`makepkg -si`:** the first try failed outside the repository (makepkg needs the folder that
  holds the PKGBUILD). README now gives the full steps: install `base-devel git`, clone, `cd`,
  then `makepkg -si`. Milestone 1's install check is still open until this works on the X395.
- **Audio (open question):** Kyle offered ElevenLabs, with a Japanese-speaking version of his
  own voice ("Kyle - A Teacher's Voice - Japanese speaking"), for listening audio. That changes
  a fixed decision (TTS is VOICEVOX), so it waits for Kyle's choice before Milestone 4, when
  audio is first generated. No ElevenLabs credits have been spent. Recommended split (see
  D-016): VOICEVOX for word and sentence audio, ElevenLabs native Japanese voices for listening
  dialogues. Kyle replied "for sure, let's get started"; I took that as the go-ahead for
  Milestone 3 and will confirm the audio split before generating any audio in Milestone 4.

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
is acceptable.** Confirmed by Kyle on 2026-12-07.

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

## Milestone 2 — placement and the ladder

### D-011 Placement banks live beside the packs
Placement questions are in `content/placement/<track>.json` (schema `PlacementBank`), not in
the rung packs: they are multiple-choice items tagged with the rung whose material they test,
and they do not need the full lesson/item graph that pack exercises point into.
- **Grammar** (80 items, Rungs 2–11, 8 per rung) is original writing, each with the reason and
  rule shown after answering. **Kyle (or a native speaker at home) should review a sample.**
- **Kanji** (160) and **vocabulary** (188) are generated by `scripts/build-placement.ts` from
  the dictionary data, deterministically. Words whose written form belongs to more than one
  JMdict entry (市場 いちば/しじょう), numerals and grammar words are left out.

### D-012 Curriculum order: which rung introduces each kanji and word
Placement must test what each rung will teach, so `import-dict` now writes a `rung` on every
kanji and word (`scripts/lib/curriculum-order.ts`), and content generation must use it:
- Kanji: old JLPT level first, then newspaper frequency, then strokes, split at the ladder's
  kanji targets. The old levels line up with the targets (103 + 181 ≈ Rung 5's 300; + 739 ≈
  Rung 9's 1,000).
- Words: the better of JMdict's newspaper band and Kanjium's novel frequency, never before
  the rung that introduces all their kanji. Newspaper frequency alone put 虐殺 (massacre) in
  A2; novel frequency brings everyday words forward.
- Rungs 2–5 come out short of their word targets (kanji limit what can be taught early);
  content generation tops them up with kana-written and loan words.

### D-013 Placement algorithm details
- Blocks of 8 questions (`tuning.placement.blockSize`), 85% to pass (7 of 8). A block stops
  as soon as the outcome cannot change, so a placement usually takes 10–30 questions.
- Starting rungs (tuning): kanji 2, vocabulary 4, grammar 5 — a little below the expected
  level so placement confirms by climbing. A failed first block steps down.
- Result = the first rung not passed (the rung to study). Rungs with nothing to test for a track
  (grammar on Rung 1) count as passed.
- Retaking placement moves the track to the new result but never lowers its ceiling.

### D-014 Untested tracks are estimated until their content exists
Listening, speaking, reading and writing need audio, recording or longer passages, which
arrive with Milestones 4–7. Until then they are placed as the lowest of related tested tracks
(listening and speaking ← grammar, vocabulary; reading and writing ← kanji, grammar),
marked "est." everywhere, and Kyle can move them lower. Their real placement tests replace the
estimate when written.

### D-015 Ceilings, verify cards and gates
- Each track stores `rung` and `ceiling` (migration 0002). The database itself refuses a rung
  above its ceiling, so "lower than placed, never higher" holds even if the UI has a bug.
- Verify cards are created for every rung below the track's ceiling, not its current rung, so
  moving a track down does not create or delete cards. They start in FSRS Review state with
  a first interval of 21 days plus a stable spread of up to 70 more (`tuning.scheduler`), so
  thousands of verify cards never arrive as one pile and trip the 150-review backlog pause.
  Creation is idempotent and re-run at every launch, so verify cards for content added later
  appear automatically.
- Japan Notes are never verified: Kyle has not read them yet.
- Gate scoring is the share correct overall plus per skill (Japan knowledge is its own skill).
  CEFR band on the result: pass → the rung's upper CEFR level; ≥ 60% → its lower level (or the
  level below, if the rung spans one level); otherwise the level below.
- Can-do statements count as met once a track's ceiling is above their rung, so moving a
  track down for review does not un-meet them. Kana statements wait for the quick kana check
  (Milestone 3/4).
- Gate tests, the kana check and JLPT mock exams are content: the screens and logic are in
  place and show "not written yet" until Milestones 4–5 add them.

### Milestone 2 demo note
- `npm run test:all`: 81 Vitest tests (placement engine, estimates, ceilings, verify cards,
  gate unlock/scoring/cooldown, CEFR bands, mock-exam offer, can-do and report, curriculum
  order) and 12 Rust tests (including a real v1 → v2 migration with snapshot, ceilings
  enforced in the database, idempotent card inserts).
- Driven in a headless browser: a simulated learner who knows grammar to Rung 6, kanji to 2
  and vocabulary to 5 was placed on grammar 7, kanji 3, vocabulary 6 in 41 questions; the
  other four tracks were estimated; grammar could then be moved down to 5 but not above 7.
- The release binary migrated the Milestone 1 database to version 2, writing a snapshot first.

## Milestone 3 — FSRS and the daily session

### D-016 Audio engines (proposed, to confirm before Milestone 4)
Word and sentence audio stays on VOICEVOX: the app draws the pitch accent over every word, and
VOICEVOX lets each accent phrase be set from the Kanjium data so the audio matches the line.
Listening dialogues and monologues would use ElevenLabs' native, standard-Japanese library
voices (several speakers, natural speed), pre-generated at build time and bundled, so the app
stays offline. Kyle's own Japanese-speaking voice is not used as the model for listening or
shadowing. Nothing is generated until Kyle confirms; each voice's terms go on the Sources screen.

### D-017 How a session fits the time
- Reviews always go first and may fill the whole session. What does not fit stays due.
- Once reviews are placed, the drill (3/6/12 min at 15/30/60) and the Japan note (3 min) are
  held back before new items take the rest. Strict "fill in order" starved the drill and the
  note every day after the second week in the 30-day simulation; both are part of the daily
  loop, so they keep their small slot.
- The spec's new-item numbers (10 words, 5 kanji, 1 grammar point at 30 minutes) are caps.
  When time is short, new items give way one at a time: kana first, then words, then kanji;
  the grammar point goes last. In the simulation a 30-minute day settles at about 7 to 10 new
  words plus the grammar point, with 80 to 100 reviews.
- Time estimates (tuning.ts): 10 s per review; per new item 15 s kana, 30 s word, 40 s kanji,
  180 s grammar point.
- The backlog pause (more than 150 due) also pauses the Japan note, because its questions
  join the reviews. The drill stays.
- A study day turns at 4 a.m. local time. Cards due any time before that count as due today.
  Cards taught but never answered (a session closed early) are due straight away.

### D-018 Answer checking and rating
- Japanese answers compare NFKC-normalised hiragana: katakana and hiragana alike,
  punctuation and spaces ignored, any accepted form (kana or kanji) right.
- Near miss: a kana-only answer within one kana edit (substitution, insertion or deletion) of
  an accepted kana form, for answers of two kana or more. One "typo?" retry; a correct retry
  rates Hard.
- Recognised slips name their rule: small っ, long vowels, small ゃゅょ, voicing marks,
  じ/ぢ and ず/づ, and particle spellings. Anything else shows the answer and the item.
- English answers: lower case, "to"/articles and bracketed notes ignored, any meaning or
  part of a meaning accepted, 1 typo allowed from 5 letters and 2 from 10. A wrong English
  answer offers "I was right" (key R), which counts it correct and rates it Good, because
  English meanings have too many valid wordings to list.
- Kana "character → sound" cards take typed romaji, in either spelling (shi or si).
- Auto-rating: wrong is Again; correct after a typo retry is Hard; correct is Easy under 4 s
  and Hard over 15 s, plus 0.5 s per typed character; Good otherwise. Keys 1 to 4 override,
  Enter continues.
- The romaji converter follows Hepburn and wāpuro spellings. "nn" before a vowel is ん plus a
  new n (konnichiha → こんにちは), so ん followed by a vowel is typed n' (tan'i → たんい).
- Grammar cards use the content's exercises when they exist: cloze, sentence building and
  pattern choice. Without one, they fall back to the grammar point's example sentences, or to
  typing the pattern for its meaning.

### D-019 Leeches and the tough items deck
A card becomes a leech at 8 lapses (spec) and again every 4 further lapses (Anki's habit).
Leeches leave the daily reviews and wait in Tough items. That screen shows the item with an
optional `mnemonic` (a new optional field on kanji, words and grammar points, written with
the content) and "fresh" example sentences: other sentences in the content that use the word
or kanji. Kyle practises them there and sends each back to the daily reviews with one click.

### D-020 FSRS settings
ts-fsrs with request_retention 0.90, short-term learning steps on, and fuzz on, so items
learned together drift apart. Tests run with fuzz off. Every review is stored in one
transaction: the card's new state and its log row, with the state before. A review whose card
changed underneath it, for example in a second window, is refused and nothing is saved.

### D-021 Time studied
Migration 0003 adds `study_sessions`. Active time only counts while the window is visible and
Kyle has typed or clicked in the last two minutes, so a session left open is not counted as
study.

### D-022 End-to-end tests: WebdriverIO `remote()` under Vitest
The daily-session test drives the release build through tauri-driver and WebKitWebDriver
using WebdriverIO's standalone `remote()` API inside Vitest, rather than the separate wdio
test runner. One test runner, fewer dependencies. WebKitWebDriver speaks classic WebDriver
only, so the test sets `wdio:enforceWebDriverClassic`. The test runs a full session with a
throwaway data folder, restarts the app and checks that the reviews were saved. It also
passes in a network namespace with only loopback up (no internet).

### D-023 Japanese input on Wayland (fcitx5 + Mozc)
The answer box leaves IME composition alone: no romaji conversion while composing, and
Enter while composing confirms the IME candidate rather than submitting. A browser test
simulates a Mozc-style composition to check this. It cannot reproduce fcitx5 on KDE Wayland
inside WebKitGTK, so **Kyle: please check on the X395** (Today → Start → any card that asks for
Japanese → switch to Mozc and type). If no IME window appears in the app, start it once from
a terminal with `GTK_IM_MODULE=fcitx nihongo-ladder` and tell me whether that fixes it. If it
does, I'll put it in the desktop launcher. The built-in romaji converter works without any
IME.

### Milestone 3 demo note
- `npm run test:all`: 153 Vitest tests and 16 Rust tests, all green. New: scheduling
  (learning to review, lapses, retention at the due date, failed verify cards, leeches),
  auto-rating, romaji to kana (24 spellings), answer checking and mistake rules, card prompts
  for every card type, the session builder (fill order, caps by session length,
  second-session caps, backlog pause at more than 150 with the reason, interleaving,
  requeue), and review storage in Rust (atomic review, stale-review refusal, study time).
- 30-day simulation (`src/core/simulation.test.ts`): a learner who recalls each card with the
  FSRS-predicted probability, 30 minutes a day.
  - Every day: new items within the caps, all due reviews cleared, the drill and a Japan note
    included, never the same item twice in a row.
  - Daily reviews settle at 80 to 100. Retention on mature cards is 0.84 to 0.96 (target
    0.90).
  - After a 30-day break the first day has more than 150 due, so new items pause with the
    reason. The backlog clears within two weeks and new items resume. Nothing is reset, and
    the only loss is the streak.
- `xvfb-run -a npm run test:e2e`: WebdriverIO drives the real release app.
  - Learn the five vowels and answer all their cards, one wrong on purpose (the reason is
    shown), skip the drill, read the bowing note, answer its questions (the typo retry works).
  - Restart the app: the report shows the same reviews and six new items. Also passes with
    no network.
- The release binary, run with no network, migrated the Milestone 2 database to version 3,
  writing a snapshot first.
- Still open: fcitx5 + Mozc in the app window on KDE Wayland (D-023), and `makepkg -si` on the
  X395 (Milestone 1).

