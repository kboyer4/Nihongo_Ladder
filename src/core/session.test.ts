import { describe, expect, it } from 'vitest';
import { newItemCaps, tuning } from '../config/tuning';
import type { PlacedTrack } from '../content/schema';
import { buildIndex, cardTypesFor } from './cards';
import { newCard, State, type CardRow } from './scheduler';
import {
  addToQueue,
  answerCurrent,
  buildSession,
  insertAvoidingNeighbours,
  interleave,
  itemOfCard,
  pickNewItems,
  startQueue,
  studyDayNumber,
  studyDayStart,
} from './session';
import { fixturePack } from './testPacks';
import { verifyCard } from './verify';

const DAY = 86_400_000;
const T0 = new Date(2026, 11, 7, 9).getTime();
const rungs = (r: number): Record<PlacedTrack, number> => ({
  kanji: r, vocabulary: r, grammar: r, listening: r, speaking: r, reading: r, writing: r,
});

const index = buildIndex([fixturePack({ rung: 2, words: 60, grammar: 5, notes: 3 })]);

function reviewCardRow(id: string, due: number, stability = 5): CardRow {
  return {
    ...verifyCard(id, T0 - 10 * DAY),
    due,
    stability,
    elapsedDays: 0,
    learningSteps: 0,
    lapses: 0,
    origin: 'taught',
    suspended: false,
    leech: false,
  };
}

describe('study days', () => {
  it('turn at 4 am local time', () => {
    const late = new Date(2026, 11, 8, 2).getTime();
    expect(studyDayStart(late)).toBe(new Date(2026, 11, 7, 4).getTime());
    expect(studyDayNumber(late)).toBe(studyDayNumber(T0));
    expect(studyDayNumber(T0 + DAY)).toBe(studyDayNumber(T0) + 1);
  });
});

describe('session builder', () => {
  it('fills in order: reviews, new items, drill, Japan note, tutor', () => {
    const cards = [reviewCardRow('word-r2-0:ja-en', T0 - DAY), reviewCardRow('word-r2-1:ja-en', T0 - DAY)];
    const plan = buildSession({ now: T0, minutes: 30, cards, index, trackRungs: rungs(2) });
    expect(plan.reviews).toHaveLength(2);
    const newWords = plan.newItems.flatMap((p) => p.itemIds).filter((id) => id.startsWith('word-'));
    const newGrammar = plan.newItems.flatMap((p) => p.itemIds).filter((id) => id.startsWith('grammar-'));
    expect(newWords).toHaveLength(newItemCaps(30).words);
    expect(newWords).not.toContain('word-r2-0');
    expect(newGrammar).toHaveLength(1);
    expect(plan.drill).not.toBeNull();
    expect(plan.noteId).toBe('note-r2-0');
    expect(plan.tutor).toBe(true);
    expect(plan.newPaused).toBeNull();
    expect(plan.minutes.total).toBeLessThanOrEqual(30);
  });

  it('scales new items with the session length', () => {
    const at = (minutes: 15 | 30 | 60) =>
      buildSession({ now: T0, minutes, cards: [], index, trackRungs: rungs(2) }).newItems.flatMap((p) => p.itemIds).filter((id) => id.startsWith('word-')).length;
    expect(at(15)).toBe(newItemCaps(15).words);
    expect(at(60)).toBe(newItemCaps(60).words);
    expect(at(15)).toBeLessThan(at(30));
  });

  it('keeps to the daily caps across two sessions on one day', () => {
    const plan = buildSession({ now: T0, minutes: 30, cards: [], index, trackRungs: rungs(2), taughtToday: { word: 10, grammar: 1 } });
    expect(plan.newItems.flatMap((p) => p.itemIds).filter((id) => !id.startsWith('kana-'))).toEqual([]);
  });

  it(`pauses new items when more than ${tuning.session.reviewBacklogLimit} reviews are due, and says why`, () => {
    const many = Array.from({ length: 200 }, (_, i) => reviewCardRow(`word-x${i}:ja-en`, T0 - DAY));
    const plan = buildSession({ now: T0, minutes: 30, cards: many, index, trackRungs: rungs(2) });
    expect(plan.newItems).toEqual([]);
    expect(plan.noteId).toBeNull();
    expect(plan.newPaused).toMatch(/200 reviews are due/u);
    expect(plan.newPaused).toMatch(/Nothing is lost/u);
    // 30 minutes hold this many reviews; the rest stay due.
    const fit = Math.floor((30 * 60) / tuning.session.secondsPerReview);
    expect(plan.reviews).toHaveLength(fit);
    expect(plan.deferredReviews).toBe(200 - fit);
    expect(plan.outOfTime[0]).toContain(`${200 - fit} due reviews`);
  });

  it('exactly at the limit still teaches new items', () => {
    const limit = Array.from({ length: tuning.session.reviewBacklogLimit }, (_, i) => reviewCardRow(`word-x${i}:ja-en`, T0 - DAY));
    expect(buildSession({ now: T0, minutes: 60, cards: limit, index, trackRungs: rungs(2) }).newPaused).toBeNull();
  });

  it('leaves out leeches, suspended cards and cards not due today', () => {
    const cards = [
      { ...reviewCardRow('word-a:ja-en', T0 - DAY), leech: true },
      { ...reviewCardRow('word-b:ja-en', T0 - DAY), suspended: true },
      reviewCardRow('word-c:ja-en', T0 + 3 * DAY),
      reviewCardRow('word-d:ja-en', T0 + 3_600_000),
    ];
    expect(buildSession({ now: T0, minutes: 15, cards, index, trackRungs: rungs(2) }).reviews).toEqual(['word-d:ja-en']);
  });

  it('rotates the skill drill daily', () => {
    const kinds = [0, 1, 2, 3, 4].map((d) => buildSession({ now: T0 + d * DAY, minutes: 30, cards: [], index, trackRungs: rungs(2) }).drill?.kind);
    expect(new Set(kinds.slice(0, 4)).size).toBe(4);
    expect(kinds[4]).toBe(kinds[0]);
  });

  it('never teaches a track above its rung', () => {
    const two = buildIndex([fixturePack({ rung: 2, words: 3 }), fixturePack({ rung: 3, words: 3 })]);
    const picked = pickNewItems(two, rungs(2), new Set(), { kana: 9, kanji: 9, word: 9, grammar: 9 }).flatMap((p) => p.itemIds);
    expect(picked).toEqual(['word-r2-0', 'word-r2-1', 'word-r2-2']);
  });
});

describe('interleaving and the review queue', () => {
  it('alternates kinds and never shows one item twice in a row', () => {
    const cards = [
      reviewCardRow('word-a:ja-en', T0 - DAY),
      reviewCardRow('word-a:en-ja', T0 - DAY),
      reviewCardRow('word-b:ja-en', T0 - DAY),
      reviewCardRow('kanji-x:meaning', T0 - DAY),
      reviewCardRow('kanji-x:reading-in-word', T0 - DAY),
      reviewCardRow('grammar-g:cloze', T0 - DAY),
    ];
    const order = interleave(cards, T0);
    expect(order).toHaveLength(6);
    for (let i = 1; i < order.length; i++) expect(itemOfCard(order[i]!)).not.toBe(itemOfCard(order[i - 1]!));
  });

  it('brings a missed card back after a gap, away from its sibling cards', () => {
    let q = startQueue(['word-a:ja-en', 'word-b:ja-en', 'word-c:ja-en', 'word-d:ja-en', 'word-a:en-ja', 'word-e:ja-en']);
    q = answerCurrent(q, T0 + 60_000, T0); // word-a:ja-en due in 1 minute: comes back
    expect(q.done).toBe(1);
    const back = q.pending.indexOf('word-a:ja-en');
    expect(back).toBeGreaterThanOrEqual(tuning.session.requeueGap);
    for (let i = 1; i < q.pending.length; i++) expect(itemOfCard(q.pending[i]!)).not.toBe(itemOfCard(q.pending[i - 1]!));
    q = answerCurrent(q, T0 + 3 * DAY, T0); // word-b done for today
    expect(q.pending).not.toContain('word-b:ja-en');
  });

  it('spreads newly taught cards among the reviews', () => {
    let q = startQueue(['word-a:ja-en', 'word-b:ja-en', 'word-c:ja-en']);
    q = addToQueue(q, ['word-n:ja-en', 'word-n:en-ja', 'word-n:audio-meaning']);
    expect(q.pending).toHaveLength(6);
    for (let i = 1; i < q.pending.length; i++) expect(itemOfCard(q.pending[i]!)).not.toBe(itemOfCard(q.pending[i - 1]!));
    expect(insertAvoidingNeighbours([], 'word-a:x', 4)).toEqual(['word-a:x']);
  });
});

describe('new cards', () => {
  it('start in the New state and due now', () => {
    const ids = cardTypesFor('word-r2-0').map((t) => newCard('word-r2-0', t, T0));
    expect(ids.map((c) => c.id)).toEqual(['word-r2-0:ja-en', 'word-r2-0:en-ja', 'word-r2-0:audio-meaning']);
    expect(ids.every((c) => c.state === State.New && c.due === T0)).toBe(true);
  });
});

describe('session bookkeeping', () => {
  it('counts items taught today and completed lessons', async () => {
    const { taughtToday, lessonsNowComplete } = await import('./session');
    const c1 = newCard('word-r2-0', 'ja-en', T0);
    const old = reviewCardRow('word-r2-1:ja-en', T0 + DAY);
    const logs = [
      { cardId: 'word-r2-2:ja-en', stateBefore: 0, reviewedAt: T0 },
      { cardId: 'grammar-r2-0:cloze', stateBefore: 0, reviewedAt: T0 - DAY },
      { cardId: 'word-r2-1:ja-en', stateBefore: 2, reviewedAt: T0 },
    ];
    expect(taughtToday([c1, old], logs, T0 + 3_600_000)).toEqual({ word: 2 });
    const small = buildIndex([fixturePack({ rung: 2, words: 2, grammar: 1 })]);
    expect(lessonsNowComplete(small, new Set(['word-r2-0', 'word-r2-1']))).toEqual(['lesson-r2-vocab']);
  });
});
