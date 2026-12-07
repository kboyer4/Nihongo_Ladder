# Nihongo Ladder — build rules for Claude Code

Transcribed from Kyle's "Nihongo Ladder: Claude Code build prompt" (2026-12-07). The rules
are binding and the milestones are the build order. If a task conflicts with a rule, stop and
ask rather than work around it. Log any choice not covered here in `DECISIONS.md`.

## Product

A private, fully offline desktop app for Kyle's Manjaro Linux computer that takes Kyle from
about N3 in speaking (weaker in kanji) to fluent Japanese, and teaches Japan itself: culture,
etiquette, social rules, law, history and daily life. Progress is a ladder of 12 rungs graded
against both the JLPT and the CEFR (the framework Kyle's Ladder English school uses).

Core loop:
1. Open the app and get one daily session sized to the time Kyle sets (15, 30 or 60 minutes).
2. Clear due reviews first (spaced repetition across kanji, words, grammar and Japan facts).
3. Learn the next new lesson in each skill track; each track sits on its own rung.
4. One skill drill that rotates daily: listening, shadowing (speaking), reading, or handwriting.
5. Read a short Japan Notes card written at the current reading level.
6. Optionally talk with Sensei, the tutor (local model by default).
7. When a track's rung is done, take its gate test to climb; lower rungs stay open.

Audience: one adult English speaker. No other users, no accounts, no telemetry, no network
use unless Kyle turns on Online mode.

## Fixed decisions

| Area | Decision |
|---|---|
| Platform | Desktop app for Manjaro Linux (KDE or GNOME), x86_64 |
| Stack | Tauri 2 (Rust core) + React + TypeScript (strict) + Vite, Tailwind |
| Storage | One local SQLite database in `~/.local/share/nihongo-ladder/`; content packs are read-only JSON bundled with the app |
| Packaging | A PKGBUILD so `makepkg -si` installs it; an AppImage as a spare |
| Network | Fully offline by default. Only network use: optional Online mode (Claude API), off until Kyle turns it on |
| Scheduler | FSRS via ts-fsrs, one scheduler for every reviewable item |
| Tutor | Sensei on a local model through Ollama by default; Online mode can route to Claude (`claude-sonnet-5-5`) with Kyle's API key |
| Speech | TTS with the VOICEVOX engine; STT with whisper.cpp and a Japanese Whisper model |
| Accounts | None. One local profile; backup is an export file saved where Kyle chooses |
| Grading | Every rung maps to a JLPT level and a CEFR level, with CEFR-style can-do statements per skill |
| Japan knowledge | Six tracks (culture, etiquette and social rules, law, history, daily life, society and modern Japan) woven into every rung |

## Architecture rules

1. No telemetry, analytics, crash reporting or update checks. With Online mode off the app makes zero network requests; a test enforces this (`tests/offline.test.ts`).
2. The Tauri capability allowlist permits HTTP only to `api.anthropic.com`, and only while Online mode is on. The API key lives in the system keyring (Secret Service), never in the database or a config file.
3. Learning logic (scheduling, rung progress, gate scoring, session building) lives in plain TypeScript in `src/core/` with no React or Tauri imports, unit tested with Vitest.
4. All tunable numbers live in `src/config/tuning.ts`, never hard-coded.
5. Curriculum content is versioned JSON validated against one Zod schema (`src/content/schema.ts`). The app refuses to load any pack that fails validation.
6. The database is versioned and migrated forward; never silently wipe progress. Take an automatic local snapshot before every migration.
7. Local services (Ollama, VOICEVOX, whisper.cpp) are optional. If one is missing, its feature shows how to install it and the rest of the app works.

## Content rules

1. Every Japanese item carries kanji, kana reading, English meaning, pitch accent and audio. Romaji is off by default.
2. Every Japan Notes card about law, rules or statistics carries a source URL and an as-of date, and is flagged for review after 12 months.
3. Teach standard Tokyo Japanese first. Mark regional dialect, slang and gendered speech clearly.
4. Politeness level (casual, polite, honorific, humble) is part of every sentence's data, and the UI shows it.
5. Use only openly licensed data and original writing. Never copy text from textbooks or paid courses.

## Learning rules

1. Reviews before new material, always. If reviews pile up past a set limit, new lessons pause until the backlog clears.
2. No item enters reviews until it has been taught with an example and audio, or verified in placement.
3. Production beats recognition: each word and grammar point is tested both ways.
4. Reading answers are typed in kana through the system IME (fcitx5 + Mozc) or the app's romaji-to-kana converter.
5. Mistakes are shown with the reason and the rule, never just "wrong".
6. Missing a day never resets progress or shames the learner. Streaks are shown but never punish.

## Working rules for Claude Code

1. Build in the milestone order below. Meet each milestone's acceptance criteria before starting the next.
2. Vitest for all learning logic and content-pack validation, Rust tests for the Tauri commands, WebdriverIO (tauri-driver) for the daily session flow.
3. Generate curriculum content in batches with Claude Code at build time, save it as JSON in `content/`, validate before committing. Kyle reviews a sample of each batch. The shipped app never needs Claude to work.
4. Keep `DECISIONS.md` for any choice not covered here.

## Folder layout

- `src/ui/` React screens (ladders, session, review, lesson, Japan Explorer, Sensei, settings, Sources)
- `src/core/` learning logic, no UI or Tauri imports (fsrs, placement, gates, session builder, answer checking, romaji-to-kana)
- `src/content/` Zod schemas and the pack loader
- `src/config/` `tuning.ts` and the ladder table
- `src-tauri/` Rust commands for the database, files, keyring and calls to Ollama, VOICEVOX and whisper.cpp on localhost
- `content/` generated JSON packs, one folder per rung (`rung-01/pack.json`), plus `SOURCES.json` and `dict/`
- `scripts/` dictionary import, content generation prompts, audio pre-generation, pack validation

## The ladder

Rungs 2 to 11 track JLPT N5 to N1 in two halves each; Rung 12 goes past N1. Kanji and word
counts are cumulative tuning values. The table lives in `src/config/ladder.ts`.

| Rung | JLPT | CEFR | Kanji | Words | Language focus | Japan focus |
|---|---|---|---|---|---|---|
| 1 | Pre-N5 | Pre-A1 | 0 | 100 | Kana check, sounds, long vowels, small っ, pitch accent basics | Map of Japan, regions and prefectures, greetings and bowing |
| 2 | N5 part 1 | A1 | 50 | 400 | です/ます, core particles, numbers, time, counters | Home manners, shoes off, money and paying, the konbini |
| 3 | N5 part 2 | A1 | 100 | 800 | Verb groups, て-form, adjectives, ある/いる, requests | Table manners, chopstick taboos, trains and IC cards |
| 4 | N4 part 1 | A2 | 200 | 1,150 | Plain form, casual speech, 〜たい, 〜ている, comparisons | Seasons, national holidays, shrines versus temples |
| 5 | N4 part 2 | A2 | 300 | 1,500 | Potential, volitional, giving and receiving | Housing, garbage sorting rules, earthquake preparedness |
| 6 | N3 part 1 | A2–B1 | 475 | 2,600 | Passive, causative, intro to keigo, 〜んです | Workplace culture, senpai and kōhai, history Jōmon to Heian |
| 7 | N3 part 2 | B1 | 650 | 3,750 | Conditionals (と ば たら なら), そうだ ようだ らしい | Everyday law: kōban, residence card, legal ages, driving rules; Kamakura to Edo |
| 8 | N2 part 1 | B1–B2 | 825 | 4,900 | Written style (だ/である), formal connectors, news vocabulary | Government, the Constitution, elections; Meiji to 1945 |
| 9 | N2 part 2 | B2 | 1,000 | 6,000 | Full keigo, business email and phone | Postwar Japan, the economy, media and pop culture |
| 10 | N1 part 1 | B2–C1 | 1,500 | 8,000 | Advanced grammar, nuance, editorials, idioms | Courts and the legal system, contracts, labor law, tax |
| 11 | N1 part 2 | C1 | 2,136 | 10,000 | Essays, debate, literary and formal grammar | Aging society, immigration, regional life, current issues |
| 12 | Beyond N1 | C1–C2 | 2,136+ | 15,000+ | Native media, Kansai and other dialects, a taste of classical Japanese | Free-choice deep dives in any track |

### Placement and gates

1. Each skill track (kanji, vocabulary, grammar, listening, speaking, reading, writing) is placed and climbs on its own. Expected start: speaking, listening and grammar near Rung 6–7; kanji and reading near Rung 2.
2. Placement is adaptive per track, climbing while Kyle scores 85%+. Kyle can move a track lower than placed but never higher.
3. Items on rungs below a track's placement are not skipped: they enter reviews as "verify" cards with a long first interval. A failed verify card drops into normal reviews with its lesson linked.
4. Home shows one ladder per track plus an overall rung (the lowest of the seven). Japan Notes follow the reading track's rung.
5. Each track's rung ends with a gate test scored on that skill plus Japan knowledge. Pass mark 80% (tuning). A failed gate gives a targeted review set and a 48-hour cooldown.
6. A gate unlocks when the rung's lessons are complete and 90% of its items are in FSRS "review" state.
7. When all tracks pass Rungs 3, 5, 7, 9 or 11, offer a full JLPT-style mock exam: timed, real section order, CEFR band on the result.
8. Every rung has CEFR-style can-do statements per skill; the profile page shows which Kyle has met.

## Language skill tracks

| Track | Teaches | Exercises | Rule |
|---|---|---|---|
| Kana | All hiragana/katakana, dakuten, combinations, long vowels, small っ | Recognition, typing, handwriting with stroke order, minimal-pair listening | Kyle already reads kana: quick timed check (95% in 2 min) plus drills for rare combinations |
| Kanji | Jōyō kanji in frequency-and-component order, with radicals | Meaning, readings in real words, stroke-order tracing, component breakdown | Always taught inside words, never readings in isolation |
| Vocabulary | Words by frequency within each rung's themes | J→E, E→J typed in kana, listening, sentence cloze | Every word has 2+ example sentences with audio and politeness level |
| Grammar | Pattern, form rules, nuance, contrast with look-alikes | Sentence building, conjugation drills, error spotting, translation | Each pattern gets a "similar patterns" panel |
| Listening | Graded dialogues and monologues, natural speed by Rung 6 | Comprehension, dictation, speed control 0.75x–1.25x | Transcript hidden until after the first listen |
| Speaking | Pronunciation, pitch accent, shadowing, conversation | Record and compare waveforms and pitch curves, AI tutor role-play | Recordings stay on the device unless sent to the tutor |
| Reading | Graded stories, then signs, menus, forms, news, essays | Comprehension, tap-to-lookup with furigana toggle, reading speed | Furigana fades: on by default to Rung 4, only for new kanji from Rung 7 |
| Writing | Handwriting kana and kanji, then sentences, emails, essays | Stroke tracing, free writing graded by the AI tutor | Compositions kept in a journal |

Pitch accent: show patterns (heiban, atamadaka, nakadaka, odaka) on every word from Rung 1 as
a line over the kana. Shadowing plays a native clip, records Kyle, draws both pitch curves on
one chart. whisper.cpp checks the words; the pitch tracker scores rhythm and pitch; Sensei adds
feedback when asked. Nothing is sent anywhere.

## Japan knowledge tracks

One short Japan Notes card a day: English with Japanese key terms at Rungs 1–5, mixed from
Rung 6, fully Japanese from Rung 9. Each card ends with 2–3 review questions that join FSRS.

Tracks: Culture; Etiquette and social rules; Law and rules; History (Jōmon to today, as a
timeline); Daily life; Society and modern Japan.

Rules:
1. Law, rules and statistics cards cite an official or reputable source (e-Gov, ministry sites, NHK, nippon.com) with an as-of date; cards older than 12 months show a "check for changes" badge.
2. History cards attach to one interactive timeline.
3. Contested history is presented from multiple documented perspectives, labeled as such.
4. Etiquette cards explain the why, and note where younger or urban Japanese differ.
5. Never present a stereotype as fact: "many" or "often", not "all".
6. A "Japan Explorer" view browses every card by track, by rung, or by prefecture on a map.

## Spaced repetition and the daily session

One FSRS scheduler, desired retention 0.90. Separate cards per direction.

| Item | Cards |
|---|---|
| Kana | Character → sound; sound (audio) → typed kana |
| Kanji | Kanji → meaning; kanji in a word → reading (typed kana); handwriting from meaning (optional) |
| Word | J→E; E→J typed; audio → meaning |
| Grammar | Cloze sentence; build the sentence from English; pick the right pattern among look-alikes |
| Japan fact | Question → answer, from the card's review questions |

Session builder:
1. Daily length 15/30/60 min, filled in order: due reviews, new lesson, skill drill, Japan Notes card, optional tutor chat.
2. New items per day default to 10 words, 5 kanji, 1 grammar point at 30 minutes, scaled with session length (all in `tuning.ts`).
3. If due reviews exceed 150, skip new items that day and say why.
4. Interleave item types; never show the same item twice in a row.
5. Typed answers are checked for kana/kanji equivalence (accept おちゃ for お茶); a near miss (one wrong kana) gets a "typo?" retry once.
6. Rating is automatic from correctness and response time; Kyle can override to Again, Hard, Good or Easy.
7. Leeches (failed 8 times) go to a "tough items" deck with a mnemonic and fresh examples.
8. A weekly summary shows reviews done, retention, words and kanji known, time studied, progress to the next gate.

Ladder English parity: CEFR-style can-do statements per skill per rung, gate tests graded per
skill as a CEFR assessment would be, progress reports that read like a school report (level per
skill, strengths, next targets).

## Sensei (AI tutor)

| Engine | When | How |
|---|---|---|
| Local (default) | Always, once installed | Ollama with a Japanese-capable open model; benchmark 2–3 candidates on Kyle's hardware in the Sensei milestone (Milestone 8; the original table says 7) and log the pick in DECISIONS.md |
| Claude (Online mode) | Only when Kyle switches Online mode on, per chat or globally | Claude API with Kyle's key: `claude-sonnet-5-5` for chat, `claude-haiku-5-5` for quick grading (needs a Claude Console key) |

A badge shows which engine is answering. Switching Online mode on asks for confirmation once per session.

Modes: Free talk (at the speaking rung, known grammar, ≤5% unknown words); Role-play (Hello
Work interview, ward office, doctor, izakaya, business call, landlord dispute); Correct my
writing (corrected version, each change explained, a more natural rewrite); Ask Sensei;
Voice (whisper.cpp in, VOICEVOX out, all local).

Tutor rules:
1. Every request carries Kyle's track rungs, known grammar and a sample of known words.
2. Replies are structured JSON (Japanese, reading, English gloss, corrections, new words), validated; on a bad response retry once, then show a plain fallback.
3. Grammar explanations in lessons always come from the reviewed curriculum, never generated live.
4. Corrections never interrupt free talk; they collect at the end (option to see live).
5. New words and corrections can be added to reviews with one tap; nothing joins automatically.
6. On law, medical or visa questions Sensei explains generally and points to the official source; never legal advice.
7. Online mode shows tokens used this month and stops at a monthly cap Kyle sets. Chats are stored only locally.

## Content sources and licensing

| Source | Used for | License and duty |
|---|---|---|
| JMdict (EDRDG) | Word meanings, readings, parts of speech | CC BY-SA 4.0; credit on the Sources screen |
| KANJIDIC2 (EDRDG) | Kanji meanings, readings, stroke counts, grades | CC BY-SA 4.0; SKIP codes have their own terms, leave them out |
| jmdict-simplified | JMdict/KANJIDIC2 as JSON | Same as the data it converts |
| KanjiVG | Stroke order SVGs | CC BY-SA 3.0; credit |
| Tatoeba | Extra example sentences | CC BY 2.0 FR (some CC0); audio only where the contributor's license allows reuse |
| ts-fsrs | Scheduling | Open source; check LICENSE |
| VOICEVOX engine | TTS, pre-generated for lessons and live for Sensei | Each voice has its own terms and credit line, shown on the Sources screen; check current terms before picking voices |
| kotoba-whisper v2.0 for whisper.cpp | Japanese STT | Apache-2.0 |
| Ollama + an open model | Sensei's local engine | Per the model's license, logged in DECISIONS.md |

Build a Sources screen listing every dataset, voice and model with its license; keep each
version and date in `content/SOURCES.json`; never ship text or audio from commercial
textbooks or courses.

## Data model

Content (JSON packs, Zod): Rung, Lesson, Kana, Kanji, Word, GrammarPoint, Sentence, JapanNote,
Exercise, Test — see `src/content/schema.ts`. Content and progress join only by stable item ids.

Progress (SQLite, migrations in `src-tauri/migrations/`): profile, cards, review_log,
lesson_progress, test_attempts, journal, tutor_chats, recordings (audio kept 30 days unless
starred). Backup is one export file (database + starred recordings, zipped); import runs the
same migrations.

## Build milestones

Each milestone ends with its acceptance criteria met, tests green, and a short demo note in DECISIONS.md.

1. **Skeleton and data.** Tauri 2 + React + TS app, SQLite schema with migrations, Zod content schema, `tuning.ts`, import pipeline for JMdict, KANJIDIC2 and KanjiVG into trimmed JSON, PKGBUILD. *Accept:* `makepkg -si` installs it on Manjaro; it opens with the network unplugged; a malformed pack is rejected with a clear error.
2. **Placement and the ladder.** Per-track adaptive placement, track ladders and overall rung on home, verify cards for lower rungs, gate tests, CEFR can-do statements. *Accept:* placement rules enforced and tested; each track placed separately.
3. **FSRS and the daily session.** ts-fsrs cards for every item type, session builder, review screen, IME and romaji-to-kana input, auto-rating, leech handling, weekly report. *Accept:* unit tests cover scheduling, backlog pause and session filling; a simulated 30 days of reviews behaves as expected.
4. **Kanji and N5–N4 content (Rungs 1–5).** Lessons, words, grammar, sentences, Japan Notes; VOICEVOX audio; KanjiVG stroke tracing. *Accept:* 300 kanji and 1,500 words with examples and audio; every law/rules card has a source and date.
5. **N3 content (Rungs 6–7).** Same pipeline, prioritized. *Accept:* rung targets met; validation passes.
6. **Japan Explorer.** Browse by track, rung and prefecture map; history timeline. *Accept:* every card reachable in ≤3 clicks; timeline shows all history cards in order.
7. **Speaking and listening.** Recording, pitch curve comparison, shadowing, dictation, speed control, whisper.cpp. *Accept:* all offline; recordings stay in the app's data folder.
8. **Sensei tutor.** Ollama local engine (benchmark models on Kyle's hardware), five modes, structured replies, voice mode; then Online mode with keyring key and spend cap. *Accept:* Online mode off → zero outbound requests; on → only `api.anthropic.com`.
9. **Rungs 8–12 content.** One rung per batch, Kyle reviews a sample. *Accept:* targets met; validation passes on every pack.
10. **Backup and polish.** Export/import, settings, Sources screen, keyboard shortcuts for every review action, accessibility pass, AppImage. *Accept:* an export from one install imports into a fresh install with identical progress.

## Commands

```bash
npm install
npm run dev              # UI in a browser (in-memory profile, nothing saved)
npm run tauri:dev        # the desktop app
npm run test:all         # typecheck, Vitest, content validation, Rust tests
npm run validate:content # before committing any content
scripts/fetch-sources.sh && npm run import:dict   # rebuild content/dict/
makepkg -si              # build and install on Manjaro
```
