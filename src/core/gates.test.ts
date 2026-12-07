import { State } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { LADDER } from '../config/ladder';
import { tuning } from '../config/tuning';
import type { PlacedTrack } from '../content/schema';
import { buildIndex, cardIdsForTrackRung, cardTypesFor, itemKind } from './cards';
import { applyGateResult, cefrBand, demonstratedCefr, gateStatus, mockExamsOffered, scoreTest, type TestAttempt } from './gates';
import { buildReport, canDoStatuses } from './report';
import { fixturePack } from './testPacks';
import { hashUnit, onVerifyFailed, planVerifyCards, verifyCard } from './verify';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 7);
const packs = [fixturePack({ rung: 2, words: 4, grammar: 2 }), fixturePack({ rung: 3, words: 5, grammar: 1, gateExercises: 8 }), fixturePack({ rung: 4, words: 3 })];
const index = buildIndex(packs);

const tracks = (rungs: Partial<Record<PlacedTrack, number>>, ceilings: Partial<Record<PlacedTrack, number>> = {}) => {
  const all = ['kanji', 'vocabulary', 'grammar', 'listening', 'speaking', 'reading', 'writing'] as const;
  return Object.fromEntries(all.map((t) => [t, { rung: rungs[t] ?? 1, ceiling: ceilings[t] ?? rungs[t] ?? 1 }])) as Record<PlacedTrack, { rung: number; ceiling: number }>;
};

describe('card types', () => {
  it('creates one card per direction', () => {
    expect(cardTypesFor('word-1')).toEqual(['ja-en', 'en-ja', 'audio-meaning']);
    expect(cardTypesFor('kanji-65e5')).toEqual(['meaning', 'reading-in-word']);
    expect(cardTypesFor('kanji-65e5', { handwriting: true })).toContain('handwriting');
    expect(cardTypesFor('grammar-x')).toEqual(['cloze', 'build', 'pick-pattern']);
    expect(cardTypesFor('kana-3042')).toEqual(['char-to-sound', 'audio-to-kana']);
    expect(cardTypesFor('sent-1')).toEqual([]);
    expect(() => itemKind('oops')).toThrow();
  });

  it('indexes items by track and rung', () => {
    expect(cardIdsForTrackRung(index, 'vocabulary', 2)).toHaveLength(4 * 3);
    expect(cardIdsForTrackRung(index, 'grammar', 2)).toHaveLength(2 * 3);
    expect(index.lessonOfItem.get('word-r3-0')).toBe('lesson-r3-vocab');
  });
});

describe('verify cards', () => {
  it('covers every rung below the placement, for that track only', () => {
    const cards = planVerifyCards(index, 'vocabulary', 4, new Set(), NOW);
    expect(cards).toHaveLength((4 + 5) * 3);
    expect(cards.every((c) => c.origin === 'verify' && c.state === State.Review)).toBe(true);
    expect(cards.some((c) => c.itemId.startsWith('grammar-'))).toBe(false);
    expect(cards.some((c) => c.itemId.startsWith('word-r4'))).toBe(false);
  });

  it('skips cards that already exist', () => {
    const existing = new Set(['word-r2-0:ja-en', 'word-r2-0:en-ja']);
    const cards = planVerifyCards(index, 'vocabulary', 3, existing, NOW);
    expect(cards).toHaveLength(4 * 3 - 2);
  });

  it('gives a long first interval, spread out, and stable between runs', () => {
    const cards = planVerifyCards(index, 'vocabulary', 4, new Set(), NOW);
    const days = cards.map((c) => (c.due - NOW) / DAY);
    const { verifyFirstIntervalDays: first, verifySpreadDays: spread } = tuning.scheduler;
    expect(Math.min(...days)).toBeGreaterThanOrEqual(first);
    expect(Math.max(...days)).toBeLessThan(first + spread);
    expect(new Set(days).size).toBeGreaterThan(5);
    expect(verifyCard('word-r2-0:ja-en', NOW)).toEqual(verifyCard('word-r2-0:ja-en', NOW));
    expect(hashUnit('a')).not.toBe(hashUnit('b'));
  });

  it('nothing is verified when placed on the lowest rung', () => {
    expect(planVerifyCards(index, 'vocabulary', 1, new Set(), NOW)).toEqual([]);
  });

  it('a failed verify card becomes a normal card with its lesson linked', () => {
    expect(onVerifyFailed(index, 'word-r3-2:en-ja')).toEqual({ origin: 'taught', lessonId: 'lesson-r3-vocab' });
  });
});

describe('gate unlock', () => {
  const allReview = (track: PlacedTrack, rung: number) => new Map(cardIdsForTrackRung(index, track, rung).map((id) => [id, State.Review as number]));
  const base = { index, track: 'vocabulary' as const, rung: 3, attempts: [] as TestAttempt[], now: NOW };

  it('says when a rung has no gate yet', () => {
    expect(gateStatus({ ...base, rung: 2, completedLessonIds: new Set(), cardStates: new Map() }).kind).toBe('no-test');
  });

  it('stays locked until lessons are complete', () => {
    const s = gateStatus({ ...base, completedLessonIds: new Set(), cardStates: allReview('vocabulary', 3) });
    expect(s.kind).toBe('locked');
    expect(s.message).toMatch(/finish 1 more lesson/u);
  });

  it('stays locked until 90% of items are in review state', () => {
    const states = allReview('vocabulary', 3);
    const ids = [...states.keys()];
    // 15 cards: 2 in learning leaves 13/15 = 86.7% < 90%
    states.set(ids[0]!, State.Learning);
    states.set(ids[1]!, State.Learning);
    const s = gateStatus({ ...base, completedLessonIds: new Set(['lesson-r3-vocab']), cardStates: states });
    expect(s.kind).toBe('locked');
    expect(s.message).toMatch(/90% .* \(now 86%\)/u);
    states.set(ids[1]!, State.Review); // 14/15 = 93%
    expect(gateStatus({ ...base, completedLessonIds: new Set(['lesson-r3-vocab']), cardStates: states }).kind).toBe('ready');
  });

  it('counts missing cards as not yet in review', () => {
    expect(gateStatus({ ...base, completedLessonIds: new Set(['lesson-r3-vocab']), cardStates: new Map() }).kind).toBe('locked');
  });

  it('a failed gate cools down for 48 hours, then opens again', () => {
    const fail: TestAttempt = { testId: 'test-r3-vocab-gate', track: 'vocabulary', scoresBySkill: {}, cefrBand: null, passed: false, takenAt: NOW };
    const inputs = { ...base, completedLessonIds: new Set(['lesson-r3-vocab']), cardStates: allReview('vocabulary', 3), attempts: [fail] };
    expect(gateStatus({ ...inputs, now: NOW + 47 * 3_600_000 }).kind).toBe('cooldown');
    expect(gateStatus({ ...inputs, now: NOW + 48 * 3_600_000 }).kind).toBe('ready');
    expect(gateStatus({ ...inputs, attempts: [fail, { ...fail, passed: true, takenAt: NOW + 3 * DAY }] }).kind).toBe('passed');
  });
});

describe('gate scoring', () => {
  const test = packs[1]!.tests[0]!;
  const exercises = new Map(packs[1]!.exercises.map((e) => [e.id, e]));
  const answers = (wrong: string[]) => new Map(packs[1]!.exercises.map((e) => [e.id, !wrong.includes(e.id)]));

  it('scores per skill, including Japan knowledge, and passes at 80%', () => {
    const s = scoreTest(test, exercises, answers(['ex-r3-gate-0', 'ex-r3-japan-0']));
    expect(s.bySkill).toEqual({ vocabulary: 7 / 8, japan: 0.5 });
    expect(s.overall).toBe(8 / 10);
    expect(s.passed).toBe(true);
  });

  it('fails below 80% and returns the targeted review set', () => {
    const s = scoreTest(test, exercises, answers(['ex-r3-gate-0', 'ex-r3-gate-1', 'ex-r3-japan-0']));
    expect(s.passed).toBe(false);
    expect(s.missedItemIds.sort()).toEqual(['word-r3-0', 'word-r3-1']);
    const out = applyGateResult(3, 3, s, NOW);
    expect(out.newRung).toBe(3);
    expect(out.cooldownUntil).toBe(NOW + 48 * 3_600_000);
    expect(out.reviewSet).toEqual(s.missedItemIds);
  });

  it('honours a per-section minimum', () => {
    const strict = { ...test, passRules: { perSectionMin: 0.6 } };
    expect(scoreTest(strict, exercises, answers(['ex-r3-japan-0'])).passed).toBe(false);
  });

  it('a pass climbs one rung and raises the ceiling', () => {
    const s = scoreTest(test, exercises, answers([]));
    expect(applyGateResult(3, 3, s, NOW)).toMatchObject({ newRung: 4, newCeiling: 4, cooldownUntil: null });
    expect(applyGateResult(12, 12, s, NOW).newRung).toBe(12);
  });
});

describe('CEFR bands', () => {
  it('reports the level a result demonstrates', () => {
    const r6 = LADDER[5]!; // A2 to B1
    expect(cefrBand(r6, 0.9, true)).toBe('B1');
    expect(cefrBand(r6, 0.7, false)).toBe('A2');
    expect(cefrBand(r6, 0.3, false)).toBe('A1');
    const r7 = LADDER[6]!; // B1
    expect(cefrBand(r7, 0.7, false)).toBe('A2');
    expect(demonstratedCefr(1)).toBe('pre-A1');
    expect(demonstratedCefr(7)).toBe('B1');
  });
});

describe('mock exams', () => {
  it('offers a level only when every track has passed its last rung', () => {
    const all = (n: number) => ({ kanji: n, vocabulary: n, grammar: n, listening: n, speaking: n, reading: n, writing: n });
    expect(mockExamsOffered(all(3))).toEqual([]);
    expect(mockExamsOffered(all(4))).toEqual(['N5']);
    expect(mockExamsOffered({ ...all(8), kanji: 4 })).toEqual(['N5']);
    expect(mockExamsOffered(all(12))).toEqual(['N5', 'N4', 'N3', 'N2', 'N1']);
  });
});

describe('can-do statements and the report', () => {
  it('marks statements met once the track is above their rung', () => {
    const s = canDoStatuses(packs, tracks({ vocabulary: 3, grammar: 2 }), false);
    const met = s.filter((x) => x.met).map((x) => x.id);
    expect(met).toEqual(['cando-r2-vocab']);
    expect(canDoStatuses(packs, tracks({}), true).filter((x) => x.track === 'kana').every((x) => x.met)).toBe(true);
  });

  it('a placement ceiling counts even after moving a track lower', () => {
    const s = canDoStatuses(packs, tracks({ vocabulary: 2 }, { vocabulary: 4 }), false);
    expect(s.filter((x) => x.met).map((x) => x.id)).toEqual(['cando-r2-vocab', 'cando-r3-vocab']);
  });

  it('reads like a school report', () => {
    const r = buildReport(packs, tracks({ kanji: 2, vocabulary: 4, grammar: 7, listening: 6, speaking: 6, reading: 2, writing: 2 }), false);
    expect(r.overallRung).toBe(2);
    expect(r.focus).toEqual(['kanji', 'reading', 'writing']);
    expect(r.strengths).toEqual(['grammar', 'listening', 'speaking']);
    const vocab = r.skills.find((s) => s.track === 'vocabulary')!;
    expect(vocab).toMatchObject({ rung: 4, jlpt: 'N4, part 1', cefr: 'A1', nextTargets: ['Vocabulary can-do 4'] });
  });
});
