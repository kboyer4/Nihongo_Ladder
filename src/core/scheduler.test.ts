import { describe, expect, it } from 'vitest';
import { tuning } from '../config/tuning';
import { verifyCard } from './verify';
import { autoRating, isLeechLapse, makeScheduler, newCard, Rating, retrievability, reviewCard, State, type CardRow } from './scheduler';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 7, 9);
const f = makeScheduler({ fuzz: false });
const ans = { text: 'x', correct: true, elapsedMs: 5000 };

function fromVerify(id: string): CardRow {
  return { ...verifyCard(id, T0), elapsedDays: 0, learningSteps: 0, lapses: 0, suspended: false, leech: false };
}

describe('scheduler', () => {
  it('moves a new card through learning into review', () => {
    let c = newCard('word-taberu', 'ja-en', T0);
    expect(c.state).toBe(State.New);
    expect(c.due).toBe(T0);
    let now = T0;
    for (let i = 0; i < 3 && c.state !== State.Review; i++) {
      c = reviewCard(c, Rating.Good, now, ans, f).card;
      now = c.due;
    }
    expect(c.state).toBe(State.Review);
    expect(c.due - c.lastReview!).toBeGreaterThanOrEqual(DAY);
  });

  it('grows intervals on success and shrinks them on a lapse', () => {
    let c = reviewCard(newCard('word-a', 'ja-en', T0), Rating.Easy, T0, ans, f).card;
    const first = c.scheduledDays;
    c = reviewCard(c, Rating.Good, c.due, ans, f).card;
    expect(c.scheduledDays).toBeGreaterThan(first);
    const before = c.stability;
    const lapse = reviewCard(c, Rating.Again, c.due, { ...ans, correct: false }, f);
    expect(lapse.card.state).toBe(State.Relearning);
    expect(lapse.card.lapses).toBe(1);
    expect(lapse.card.stability).toBeLessThan(before);
    expect(lapse.log.stateBefore).toBe(State.Review);
    expect(lapse.log.correct).toBe(false);
  });

  it('keeps retention near 90% at the scheduled due date', () => {
    let c = reviewCard(newCard('word-a', 'ja-en', T0), Rating.Easy, T0, ans, f).card;
    c = reviewCard(c, Rating.Good, c.due, ans, f).card;
    expect(retrievability(c, c.due, f)).toBeGreaterThan(0.87);
    expect(retrievability(c, c.due, f)).toBeLessThan(0.93);
  });

  it('turns a failed verify card into a normal card', () => {
    const v = fromVerify('word-a:ja-en');
    const out = reviewCard(v, Rating.Again, v.due, { ...ans, correct: false }, f);
    expect(out.verifyFailed).toBe(true);
    expect(out.card.origin).toBe('taught');
    const ok = reviewCard(v, Rating.Good, v.due, ans, f);
    expect(ok.verifyFailed).toBe(false);
    expect(ok.card.origin).toBe('verify');
  });

  it(`flags a leech at ${tuning.scheduler.leechLapseThreshold} lapses and again every ${tuning.scheduler.leechRepeatEvery}`, () => {
    expect(isLeechLapse(7)).toBe(false);
    expect(isLeechLapse(8)).toBe(true);
    expect(isLeechLapse(10)).toBe(false);
    expect(isLeechLapse(12)).toBe(true);
    let c = fromVerify('kanji-a:meaning');
    let flagged = 0;
    for (let i = 0; i < 8; i++) {
      const lapse = reviewCard(c, Rating.Again, c.due, { ...ans, correct: false }, f);
      if (lapse.becameLeech) flagged += 1;
      c = lapse.card;
      // relearn back into review
      while (c.state !== State.Review) c = reviewCard(c, Rating.Good, c.due, ans, f).card;
    }
    expect(c.lapses).toBe(8);
    expect(c.leech).toBe(true);
    expect(flagged).toBe(1);
  });
});

describe('auto-rating', () => {
  it('rates from correctness and time, allowing time for typing', () => {
    expect(autoRating({ correct: false, elapsedMs: 1000 })).toBe(Rating.Again);
    expect(autoRating({ correct: true, elapsedMs: 1000, retried: true })).toBe(Rating.Hard);
    expect(autoRating({ correct: true, elapsedMs: 2000 })).toBe(Rating.Easy);
    expect(autoRating({ correct: true, elapsedMs: 8000 })).toBe(Rating.Good);
    expect(autoRating({ correct: true, elapsedMs: 20000 })).toBe(Rating.Hard);
    expect(autoRating({ correct: true, elapsedMs: 5000, typedChars: 4 })).toBe(Rating.Easy);
  });
});
