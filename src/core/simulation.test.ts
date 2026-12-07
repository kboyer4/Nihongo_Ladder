/**
 * Milestone 3 acceptance: a simulated 30 days of reviews behaves as expected.
 * A learner who recalls each card with the FSRS-predicted probability does one 30-minute
 * session a day; then takes a long break, to check the backlog pause and recovery.
 */
import { describe, expect, it } from 'vitest';
import { newItemCaps, tuning } from '../config/tuning';
import type { PlacedTrack } from '../content/schema';
import { buildIndex, cardTypesFor } from './cards';
import { autoRating, makeScheduler, newCard, retrievability, reviewCard, State, type CardRow, type ReviewLogRow } from './scheduler';
import { addToQueue, answerCurrent, buildSession, itemOfCard, startQueue, type SessionPlan } from './session';
import { fixturePack } from './testPacks';
import { verifyCard } from './verify';
import { weeklySummary } from './weekly';

const DAY = 86_400_000;
const T0 = new Date(2026, 11, 7, 19).getTime();
const f = makeScheduler({ fuzz: false });
const rungs: Record<PlacedTrack, number> = { kanji: 2, vocabulary: 2, grammar: 2, listening: 2, speaking: 2, reading: 2, writing: 2 };
const index = buildIndex([fixturePack({ rung: 2, words: 600, grammar: 40, notes: 40 })]);

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface DayResult {
  plan: SessionPlan;
  reviewsDone: number;
  newCards: number;
  repeatsInARow: number;
}

class Learner {
  cards = new Map<string, CardRow>();
  logs: ReviewLogRow[] = [];
  sessions: { startedAt: number; activeMs: number }[] = [];
  random = rng(7);

  studyDay(now: number): DayResult {
    const plan = buildSession({ now, minutes: 30, cards: [...this.cards.values()], index, trackRungs: rungs });
    // Teach new items and the Japan note: their cards join the queue.
    const taught: string[] = [];
    const itemIds = [...plan.newItems.flatMap((p) => p.itemIds), ...(plan.noteId ? [plan.noteId] : [])];
    for (const itemId of itemIds) {
      for (const t of cardTypesFor(itemId, { note: index.notes.get(itemId) })) {
        const c = newCard(itemId, t, now);
        this.cards.set(c.id, c);
        taught.push(c.id);
      }
    }
    let q = addToQueue(startQueue(plan.reviews), taught);
    let t = now;
    let prev: string | null = null;
    let repeatsInARow = 0;
    let reviewsDone = 0;
    while (q.pending.length > 0 && reviewsDone < 2000) {
      const id = q.pending[0]!;
      if (itemOfCard(id) === prev && new Set(q.pending.map(itemOfCard)).size > 1) repeatsInARow += 1;
      const card = this.cards.get(id)!;
      const p = card.state === State.New ? 0.75 : retrievability(card, t, f);
      const correct = this.random() < p;
      const elapsedMs = 4000 + this.random() * 9000;
      const out = reviewCard(card, autoRating({ correct, elapsedMs }), t, { text: null, correct, elapsedMs }, f);
      this.cards.set(id, out.card);
      this.logs.push(out.log);
      q = answerCurrent(q, out.card.due, t);
      prev = itemOfCard(id);
      reviewsDone += 1;
      t += elapsedMs + 2000;
    }
    this.sessions.push({ startedAt: now, activeMs: t - now });
    return { plan, reviewsDone, newCards: taught.length, repeatsInARow };
  }
}

describe('30 simulated days at 30 minutes a day', () => {
  const learner = new Learner();
  const days: DayResult[] = [];
  for (let d = 0; d < 30; d++) days.push(learner.studyDay(T0 + d * DAY));

  it('teaches new items every day, within the caps and the time, while reviews stay under the limit', () => {
    const caps = newItemCaps(30);
    for (const [d, day] of days.entries()) {
      expect(day.plan.newPaused).toBeNull();
      const ids = day.plan.newItems.flatMap((p) => p.itemIds);
      const words = ids.filter((i) => i.startsWith('word-')).length;
      expect(words).toBeLessThanOrEqual(caps.words);
      // The grammar point gives way last when time is short.
      expect(ids.filter((i) => i.startsWith('grammar-'))).toHaveLength(caps.grammar);
      // While reviews are few, the full cap fits.
      if (d < 10) expect(words).toBe(caps.words);
      expect(day.plan.dueCount).toBeLessThanOrEqual(tuning.session.reviewBacklogLimit);
    }
    const words = new Set([...learner.cards.values()].filter((c) => c.itemId.startsWith('word-')).map((c) => c.itemId));
    expect(words.size).toBeGreaterThan(0.75 * 30 * caps.words);
  });

  it('clears every due review each day and fits the planned time', () => {
    for (const day of days) {
      expect(day.plan.deferredReviews).toBe(0);
      expect(day.plan.minutes.total).toBeLessThanOrEqual(30);
    }
    // Daily load settles: the last week's due counts are steady, not climbing without bound.
    const lastWeek = days.slice(-7).map((d) => d.plan.dueCount);
    expect(Math.max(...lastWeek)).toBeLessThan(140);
  });

  it('keeps retention on mature cards near the 90% target', () => {
    const mature = learner.logs.filter((l) => l.stateBefore === State.Review);
    expect(mature.length).toBeGreaterThan(300);
    const kept = mature.filter((l) => l.rating > 1).length / mature.length;
    expect(kept).toBeGreaterThan(0.84);
    expect(kept).toBeLessThan(0.96);
  });

  it('never shows the same item twice in a row while others are waiting', () => {
    expect(days.reduce((s, d) => s + d.repeatsInARow, 0)).toBe(0);
  });

  it('reads one Japan Notes card a day and adds its questions to reviews', () => {
    expect(days.every((d) => d.plan.noteId !== null)).toBe(true);
    expect(new Set(days.map((d) => d.plan.noteId)).size).toBe(30);
  });

  it('reports the week', () => {
    const now = T0 + 29 * DAY + 3_600_000;
    const w = weeklySummary({ now, logs: learner.logs, cards: [...learner.cards.values()], sessions: learner.sessions, index, trackRungs: rungs });
    expect(w.reviewsDone).toBeGreaterThan(500);
    expect(w.daysStudied).toBe(7);
    expect(w.streak).toBe(30);
    expect(w.wordsKnown).toBeGreaterThan(150);
    expect(w.retention).toBeGreaterThan(0.84);
    expect(w.minutesStudied).toBeGreaterThan(7 * 10);
    const lastWeek = days.slice(-7).reduce((n, d) => n + d.plan.newItems.flatMap((p) => p.itemIds).length + (d.plan.noteId ? 1 : 0), 0);
    expect(w.newItemsLearned).toBe(lastWeek);
  });

  describe('after a 30-day break', () => {
    const back = T0 + 60 * DAY;
    const after: DayResult[] = [];
    for (let d = 0; d < 21; d++) after.push(learner.studyDay(back + d * DAY));

    it('pauses new items while the backlog is over the limit and says why', () => {
      const first = after[0]!;
      expect(first.plan.dueCount).toBeGreaterThan(tuning.session.reviewBacklogLimit);
      expect(first.plan.newPaused).toMatch(/new lessons are paused/u);
      expect(first.plan.newItems).toEqual([]);
      expect(first.plan.reviews.length).toBe(Math.floor((30 * 60) / tuning.session.secondsPerReview));
    });

    it('works the backlog down and then resumes new items, losing no progress', () => {
      const resumed = after.findIndex((d) => d.plan.newPaused === null);
      expect(resumed).toBeGreaterThan(0);
      expect(resumed).toBeLessThan(14);
      // Once under the limit it stays under, and new items come back as time allows.
      const rest = after.slice(resumed);
      expect(rest.every((d) => d.plan.newPaused === null)).toBe(true);
      expect(rest.filter((d) => d.plan.newItems.length > 0).length).toBeGreaterThan(rest.length / 2);
      // Nothing was reset: every card still exists and most remain in long-term review.
      const all = [...learner.cards.values()];
      expect(all.filter((c) => c.state === State.Review).length / all.length).toBeGreaterThan(0.8);
    });

    it('never counts the break against the learner beyond ending the streak', () => {
      const now = back + 20 * DAY + 3_600_000;
      const w = weeklySummary({ now, logs: learner.logs, cards: [...learner.cards.values()], sessions: learner.sessions, index, trackRungs: rungs });
      expect(w.streak).toBe(21);
      expect(w.wordsKnown).toBeGreaterThan(200);
    });
  });
});

describe('verify cards from placement', () => {
  it('arrive spread out, never as one pile', () => {
    const now = T0;
    const verify = Array.from({ length: 1500 }, (_, i) => verifyCard(`word-v${i}:ja-en`, now));
    const perDay = new Map<number, number>();
    for (const c of verify) perDay.set(Math.floor((c.due - now) / DAY), (perDay.get(Math.floor((c.due - now) / DAY)) ?? 0) + 1);
    expect(Math.min(...perDay.keys())).toBe(tuning.scheduler.verifyFirstIntervalDays);
    expect(Math.max(...perDay.values())).toBeLessThan(40);
  });
});
