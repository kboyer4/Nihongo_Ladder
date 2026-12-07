# Nihongo Ladder

A private, fully offline desktop app (Tauri 2 + React + TypeScript) for climbing from beginner
to fluent Japanese across 12 rungs graded against the JLPT and the CEFR, with Japan culture,
etiquette, law, history and daily life alongside the language.

- Build rules and milestones: [CLAUDE.md](CLAUDE.md)
- Choices made along the way, open questions and milestone demo notes: [DECISIONS.md](DECISIONS.md)

## Install on Manjaro

`makepkg` reads the `PKGBUILD` in the current folder, so get the code first and run it from
inside the folder:

```bash
sudo pacman -S --needed base-devel git
git clone https://github.com/kboyer4/nihongo_ladder.git
cd nihongo_ladder
makepkg -si
```

`-s` installs the build tools it needs (Node.js, Rust, WebKitGTK) and `-i` installs the app.
To update later: `git pull` in the same folder, then `makepkg -si` again.

## Develop

```bash
npm install
npm run tauri:dev     # desktop app
npm run test:all      # typecheck, Vitest, content validation, Rust tests
```

The browser tests in `tests/offline.test.ts` use Playwright's Chromium; on a fresh machine run
`npx playwright install chromium` once.

The end-to-end test drives the real desktop app through WebdriverIO and tauri-driver:

```bash
cargo install tauri-driver   # once; WebKitWebDriver already comes with webkit2gtk-4.1
npm run tauri:build
npm run test:e2e             # headless: xvfb-run -a npm run test:e2e
```

It uses a throwaway profile in /tmp, never your real progress.

Data lives in `~/.local/share/nihongo-ladder/` (progress database and pre-migration snapshots).
