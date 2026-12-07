/**
 * The daily session flow in the real app (Working rule 2): open Today, learn the new
 * lesson, answer every card (one wrong on purpose), skip the drill, read the Japan note,
 * finish, then restart the app and check that everything was saved.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { remote } from 'webdriverio';
import { APP } from './setup';

type Browser = Awaited<ReturnType<typeof remote>>;
let browser: Browser | undefined;

const KANA: Record<string, [string, string]> = {
  'kana-3042': ['a', 'あ'],
  'kana-3044': ['i', 'い'],
  'kana-3046': ['u', 'う'],
  'kana-3048': ['e', 'え'],
  'kana-304a': ['o', 'お'],
};
const NOTE: Record<string, string> = { q0: 'eshaku', q1: '45 degrees' };

async function launch(): Promise<Browser> {
  return remote({
    hostname: '127.0.0.1',
    port: 4444,
    logLevel: 'warn',
    // WebKitWebDriver speaks classic WebDriver only (no BiDi webSocketUrl).
    capabilities: { browserName: 'wry', 'wdio:enforceWebDriverClassic': true, 'tauri:options': { application: APP } } as WebdriverIO.Capabilities,
  });
}

const byTest = (b: Browser, id: string) => b.$(`[data-testid="${id}"]`);

async function answerFor(cardId: string, wrongOnce: { done: boolean }): Promise<string> {
  const [itemId, type] = cardId.split(':') as [string, string];
  if (itemId.startsWith('note-')) return NOTE[type] ?? '';
  const k = KANA[itemId];
  if (!k) throw new Error(`unexpected card ${cardId}`);
  if (type === 'char-to-sound' && !wrongOnce.done) {
    wrongOnce.done = true;
    return 'ka';
  }
  return k[0]; // romaji; the app converts it to kana for audio-to-kana cards
}

afterEach(async () => {
  await browser?.deleteSession();
  browser = undefined;
});

describe('daily session', () => {
  it('runs a full session and keeps the progress after a restart', async () => {
    browser = await launch();
    const b = browser;
    await byTest(b, 'start-today').waitForClickable({ timeout: 30_000 });
    await byTest(b, 'start-today').click();
    await byTest(b, 'start').click();

    const wrongOnce = { done: false };
    let answers = 0;
    let sawWrong = false;
    for (let step = 0; step < 80; step++) {
      if (await byTest(b, 'session-done').isExisting()) break;
      if (await byTest(b, 'teach').isExisting()) {
        await byTest(b, 'next-item').click();
        continue;
      }
      if (await byTest(b, 'drill').isExisting()) {
        await byTest(b, 'skip-drill').click();
        continue;
      }
      if (await byTest(b, 'note').isExisting()) {
        await byTest(b, 'note-read').click();
        continue;
      }
      const review = byTest(b, 'review');
      if (await review.isExisting()) {
        const cardId = await review.getAttribute('data-card');
        const input = b.$('input[aria-label="Your answer"]');
        await input.waitForEnabled();
        await input.setValue(await answerFor(cardId!, wrongOnce));
        await b.keys('Enter');
        await byTest(b, 'feedback').waitForExist({ timeout: 5000 });
        const verdict = await byTest(b, 'verdict').getText();
        if (verdict === 'Not quite') {
          sawWrong = true;
          // Mistakes come with the reason, never just "wrong".
          expect(await byTest(b, 'feedback').getText()).toMatch(/This is read “a”, not “ka”/u);
        }
        answers += 1;
        await b.pause(350);
        await byTest(b, 'continue').click();
        await b.pause(100);
        continue;
      }
      await b.pause(200);
    }
    expect(await byTest(b, 'session-done').isExisting()).toBe(true);
    expect(sawWrong).toBe(true);
    // 5 kana x 2 cards, the missed card again, 2 Japan Notes questions.
    expect(answers).toBeGreaterThanOrEqual(13);
    expect(existsSync(join(inject('dataDir'), 'progress.sqlite3'))).toBe(true);

    // Restart: the same profile shows the week's reviews and no repeat of the lesson.
    await b.deleteSession();
    browser = await launch();
    const b2 = browser;
    await (await b2.$('button=Report')).waitForClickable({ timeout: 30_000 });
    await (await b2.$('button=Report')).click();
    await byTest(b2, 'weekly').waitForDisplayed({ timeout: 10_000 });
    const weekly = await byTest(b2, 'weekly').getText();
    // WebKit joins block text without separators: "Reviews done13Retention…"
    const reviews = Number(/Reviews done\s*(\d+)/u.exec(weekly)?.[1]);
    expect(reviews).toBe(answers);
    expect(weekly).toMatch(/New items\s*6/u); // five vowels and one Japan note
    await (await b2.$('button=Today')).click();
    expect(await byTest(b2, 'session-overview').getText()).toMatch(/Nothing new available|Nothing due/u);
  });
});
