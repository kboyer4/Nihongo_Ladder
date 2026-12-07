/**
 * Architecture rule 1: with Online mode off, the app makes zero network requests.
 * Static checks on the code and Tauri config, plus a run of the built UI in Chromium
 * that records every request the page makes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function files(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, dir))) {
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) out.push(...files(p, exts));
    else if (exts.some((e) => name.endsWith(e)) && !/\.test\.tsx?$/u.test(name)) out.push(p);
  }
  return out;
}

describe('offline by construction', () => {
  it('front-end code has no network APIs', () => {
    const banned = /\b(fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|navigator\.connection)/u;
    const offenders = files('src', ['.ts', '.tsx']).filter((f) => banned.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('Rust core has no HTTP client, updater or telemetry crates', () => {
    const cargo = read('src-tauri/Cargo.toml');
    for (const crate of ['reqwest', 'ureq', 'hyper', 'tauri-plugin-http', 'tauri-plugin-updater', 'sentry', 'tauri-plugin-shell']) {
      expect(cargo, crate).not.toMatch(new RegExp(`^${crate}\\s*=`, 'mu'));
    }
  });

  it('no analytics, crash-reporting or update packages', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies?: object; devDependencies?: object };
    const names = Object.keys({ ...pkg.dependencies });
    expect(names.filter((n) => /sentry|analytics|posthog|mixpanel|segment|bugsnag|updater|plugin-http/u.test(n))).toEqual([]);
  });

  it('the window may only use core permissions', () => {
    const caps = readdirSync(join(root, 'src-tauri/capabilities')).map((f) => JSON.parse(read(`src-tauri/capabilities/${f}`)) as { permissions: unknown[] });
    const perms = caps.flatMap((c) => c.permissions.map((p) => (typeof p === 'string' ? p : (p as { identifier: string }).identifier)));
    expect(perms.every((p) => p.startsWith('core:'))).toBe(true);
  });

  it('the content security policy only allows the app itself and IPC', () => {
    const conf = JSON.parse(read('src-tauri/tauri.conf.json')) as { app: { security: { csp: Record<string, string> } } };
    const csp = conf.app.security.csp;
    expect(csp['default-src']).toBe("'self'");
    expect(csp['connect-src']!.split(/\s+/u).sort()).toEqual(["'self'", 'http://ipc.localhost', 'ipc:']);
    for (const [directive, value] of Object.entries(csp)) {
      expect(value, directive).not.toMatch(/https:|\*|wss?:/u);
    }
  });

  it('the page loads no remote fonts, scripts or styles', () => {
    const html = read('index.html') + files('src', ['.css']).map(read).join('\n');
    expect(html).not.toMatch(/https?:\/\/(?!ipc\.localhost)/u);
  });
});

describe('built UI makes no outside requests', () => {
  let server: import('vite').PreviewServer | undefined;
  let browser: import('playwright').Browser | undefined;

  beforeAll(async () => {
    const { build, preview } = await import('vite');
    await build({ root, logLevel: 'silent' });
    server = await preview({ root, logLevel: 'silent', preview: { port: 4179, strictPort: true, host: '127.0.0.1' } });
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => server?.httpServer.close(() => resolve()) ?? resolve());
  });

  it('every request stays on the local origin, on every screen', async () => {
    const context = await browser!.newContext();
    const page = await context.newPage();
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    const origin = 'http://127.0.0.1:4179';
    await page.goto(origin);
    await page.getByRole('heading', { name: /Overall rung|Rung 1/u }).first().waitFor();
    for (const name of ['Today', 'Tough items', 'Report', 'Placement', 'Settings', 'Sources', 'Ladders']) {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click();
      await page.waitForLoadState('networkidle');
    }
    const outside = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:'));
    expect(outside).toEqual([]);
    expect(requests.length).toBeGreaterThan(0);
    await context.close();
  }, 60_000);

  it('leaves IME composition alone: no romaji conversion and Enter picks the candidate', async () => {
    const context = await browser!.newContext();
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4179');
    await page.getByTestId('start-today').click();
    await page.getByTestId('start').click();
    while (await page.getByTestId('teach').count()) await page.getByTestId('next-item').click();
    const KANA: Record<string, string> = { 'kana-3042': 'a', 'kana-3044': 'i', 'kana-3046': 'u', 'kana-3048': 'e', 'kana-304a': 'o' };
    const input = page.getByLabel('Your answer');
    // Answer romaji cards until a card that wants Japanese typed.
    for (let i = 0; i < 12; i++) {
      const card = (await page.getByTestId('review').getAttribute('data-card'))!;
      if (card.endsWith(':audio-to-kana')) break;
      await input.fill(KANA[card.split(':')[0]!]!);
      await input.press('Enter');
      await page.getByTestId('continue').waitFor();
      await page.waitForTimeout(320);
      await page.getByTestId('continue').click();
    }
    const card = (await page.getByTestId('review').getAttribute('data-card'))!;
    expect(card).toMatch(/:audio-to-kana$/u);
    const want = { 'kana-3042': 'あ', 'kana-3044': 'い', 'kana-3046': 'う', 'kana-3048': 'え', 'kana-304a': 'お' }[card.split(':')[0]!]!;
    await input.focus();
    const cdp = await context.newCDPSession(page);
    // Mozc-style composition: the converter must not touch it, and Enter must not submit.
    await cdp.send('Input.imeSetComposition', { text: 'ka', selectionStart: 2, selectionEnd: 2 });
    expect(await input.inputValue()).toBe('ka');
    await page.keyboard.press('Enter');
    expect(await page.getByTestId('feedback').count()).toBe(0);
    await cdp.send('Input.insertText', { text: want });
    expect(await input.inputValue()).toBe(want);
    await page.waitForTimeout(50);
    await input.press('Enter');
    await expect(page.getByTestId('verdict').innerText()).resolves.toBe('Correct');
    await context.close();
  }, 60_000);
});

