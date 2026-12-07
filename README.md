# Nihongo Ladder

A private, fully offline desktop app (Tauri 2 + React + TypeScript) for climbing from beginner
to fluent Japanese across 12 rungs graded against the JLPT and the CEFR, with Japan culture,
etiquette, law, history and daily life alongside the language.

- Build rules and milestones: [CLAUDE.md](CLAUDE.md)
- Choices made along the way, open questions and milestone demo notes: [DECISIONS.md](DECISIONS.md)

## Install on Manjaro

```bash
sudo pacman -S --needed base-devel nodejs npm rust webkit2gtk-4.1 noto-fonts-cjk
makepkg -si
```

## Develop

```bash
npm install
npm run tauri:dev     # desktop app
npm run test:all      # typecheck, Vitest, content validation, Rust tests
```

The browser tests in `tests/offline.test.ts` use Playwright's Chromium; on a fresh machine run
`npx playwright install chromium` once.

Data lives in `~/.local/share/nihongo-ladder/` (progress database and pre-migration snapshots).
