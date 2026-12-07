import { describe, expect, it } from 'vitest';
import type { PlacementItem } from '../content/schema';
import {
  answerPlacement,
  canMoveTrackTo,
  derivedRung,
  neededToPass,
  nextItemId,
  startPlacement,
  summarise,
  applyPlacement,
  estimateUntested,
  type PlacementOptions,
  type PlacementState,
} from './placement';

/** A bank with `perRung` items on each listed rung. */
function bank(rungs: number[], perRung = 10): PlacementItem[] {
  return rungs.flatMap((r) =>
    Array.from({ length: perRung }, (_, i) => ({ id: `place-grammar-r${r}-${i}`, rung: r, prompt: 'q', choices: ['a', 'b'], answer: 0, explanation: '' })),
  );
}

const opts = (startRung: number, over: Partial<PlacementOptions> = {}): PlacementOptions => ({
  climbScore: 0.85,
  blockSize: 8,
  startRung,
  random: () => 0.5,
  ...over,
});

/** Answer until done; `knows(rung, indexInBlock)` decides correctness. */
function run(state: PlacementState, knows: (rung: number, i: number) => boolean): PlacementState {
  let s = state;
  for (let guard = 0; guard < 500 && s.result === null; guard++) {
    const id = nextItemId(s)!;
    s = answerPlacement(s, id, knows(s.rung, s.block.length));
  }
  return s;
}

/** A learner who knows everything up to and including `level`. */
const knowsUpTo = (level: number) => (rung: number) => rung <= level;

describe('placement thresholds', () => {
  it('needs 85% of a block', () => {
    expect(neededToPass(8, 0.85)).toBe(7);
    expect(neededToPass(10, 0.85)).toBe(9);
    expect(neededToPass(20, 0.85)).toBe(17);
  });
});

describe('adaptive placement', () => {
  const rungs = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  it('climbs while scoring 85% and places on the first rung not passed', () => {
    const s = run(startPlacement('grammar', bank(rungs), opts(5)), knowsUpTo(6));
    const sum = summarise(s);
    expect(sum.rung).toBe(7);
    expect(sum.passed).toEqual([1, 5, 6]);
    expect(sum.failed).toEqual([7]);
  });

  it('steps down when the first block fails, and stops at the first pass', () => {
    const s = run(startPlacement('grammar', bank(rungs), opts(5)), knowsUpTo(3));
    const sum = summarise(s);
    expect(sum.rung).toBe(4);
    expect(sum.failed).toEqual([4, 5]);
    expect(sum.passed).toContain(3);
  });

  it('places a beginner on the lowest rung that has material for the track', () => {
    // Grammar starts on Rung 2 (Rung 1 has no grammar), so failing everything places on 2.
    const s = run(startPlacement('grammar', bank(rungs), opts(5)), () => false);
    expect(s.result).toBe(2);
    expect(run(startPlacement('kanji', bank([1, 2, 3]), opts(2)), () => false).result).toBe(1);
  });

  it('places on Rung 12 when every testable rung passes', () => {
    const s = run(startPlacement('grammar', bank(rungs), opts(5)), () => true);
    expect(s.result).toBe(12);
  });

  it('one miss in eight still climbs; two misses do not', () => {
    const oneMiss = run(startPlacement('grammar', bank([5, 6]), opts(5)), (r, i) => r === 5 && i !== 3);
    expect(summarise(oneMiss).passed).toContain(5);
    const twoMiss = run(startPlacement('grammar', bank([4, 5]), opts(5)), (r, i) => (r === 5 ? i > 1 : true));
    expect(summarise(twoMiss).failed).toContain(5);
    expect(summarise(twoMiss).rung).toBe(5);
  });

  it('stops a block early once the outcome is decided', () => {
    // Two misses up front make 7/8 impossible: the block ends after 2 questions.
    const s0 = startPlacement('grammar', bank([5]), opts(5));
    let s = answerPlacement(s0, nextItemId(s0)!, false);
    s = answerPlacement(s, nextItemId(s)!, false);
    expect(s.result).toBe(5);
    expect(s.history).toHaveLength(2);
  });

  it('uses a smaller block when a rung has fewer items', () => {
    const s = startPlacement('grammar', bank([5], 4), opts(5));
    expect(s.blockSize).toBe(4);
    const done = run(s, () => true);
    expect(done.history).toHaveLength(4); // needs 4/4 (ceil 3.4)
  });

  it('never asks the same item twice', () => {
    const s = run(startPlacement('grammar', bank(rungs), opts(5)), (r, i) => r <= 6 || i % 2 === 0);
    const ids = s.history.map((a) => a.itemId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('starts inside the range the bank covers', () => {
    expect(startPlacement('kanji', bank([2, 3]), opts(9)).rung).toBe(3);
    expect(startPlacement('kanji', bank([4, 5]), opts(1)).rung).toBe(4);
  });

  it('an empty bank places on Rung 1 without asking anything', () => {
    expect(startPlacement('grammar', [], opts(5)).result).toBe(1);
  });

  it('rejects an answer to the wrong item', () => {
    const s = startPlacement('grammar', bank([5]), opts(5));
    expect(() => answerPlacement(s, 'place-grammar-other', true)).toThrow(/expected an answer/u);
  });

  it('places each track separately', () => {
    const kanji = summarise(run(startPlacement('kanji', bank([2, 3, 4, 5]).map((x) => ({ ...x, id: x.id.replace('grammar', 'kanji') })), opts(2)), knowsUpTo(2)));
    const grammar = summarise(run(startPlacement('grammar', bank(rungs), opts(5)), knowsUpTo(6)));
    expect([kanji.track, kanji.rung]).toEqual(['kanji', 3]);
    expect([grammar.track, grammar.rung]).toEqual(['grammar', 7]);
  });
});

describe('estimated tracks', () => {
  it('takes the lowest of the tracks it is estimated from', () => {
    const tested = { kanji: 2, vocabulary: 5, grammar: 7 };
    expect(derivedRung('listening', tested)).toBe(5);
    expect(derivedRung('reading', tested)).toBe(2);
    expect(derivedRung('writing', tested)).toBe(2);
    expect(derivedRung('listening', { grammar: 7 })).toBeNull();
    expect(derivedRung('kanji', tested)).toBeNull();
  });
});

describe('moving a track', () => {
  it('allows lower than placed, never higher', () => {
    expect(canMoveTrackTo(4, 6)).toEqual({ ok: true });
    expect(canMoveTrackTo(6, 6)).toEqual({ ok: true });
    expect(canMoveTrackTo(7, 6).ok).toBe(false);
    expect(canMoveTrackTo(0, 6).ok).toBe(false);
  });
});

describe('saving placement', () => {
  const empty = { trackRungs: {}, trackCeilings: {}, placement: {} };

  it('sets rung and ceiling, and records how the track was placed', () => {
    const s = applyPlacement(empty, [{ track: 'grammar', rung: 7, method: 'test', asked: 20, correct: 17 }], 5);
    expect(s.trackRungs.grammar).toBe(7);
    expect(s.trackCeilings.grammar).toBe(7);
    expect(s.placement.grammar).toEqual({ rung: 7, method: 'test', asked: 20, correct: 17, at: 5 });
  });

  it('never lowers a ceiling earned earlier', () => {
    const before = { trackRungs: { grammar: 8 }, trackCeilings: { grammar: 8 }, placement: {} };
    const s = applyPlacement(before, [{ track: 'grammar', rung: 6, method: 'test', asked: 10, correct: 8 }], 5);
    expect(s.trackRungs.grammar).toBe(6);
    expect(s.trackCeilings.grammar).toBe(8);
  });

  it('estimates untested tracks from tested ones, and never overrides a tested track', () => {
    const p = applyPlacement(
      empty,
      [
        { track: 'kanji', rung: 2, method: 'test', asked: 8, correct: 7 },
        { track: 'vocabulary', rung: 5, method: 'test', asked: 8, correct: 7 },
        { track: 'grammar', rung: 7, method: 'test', asked: 8, correct: 7 },
      ],
      0,
    ).placement;
    const est = estimateUntested(p);
    expect(Object.fromEntries(est.map((e) => [e.track, e.rung]))).toEqual({ listening: 5, speaking: 5, reading: 2, writing: 2 });
    expect(est.every((e) => e.method === 'estimated')).toBe(true);
    const withListening = { ...p, listening: { rung: 6, method: 'test' as const, asked: 8, correct: 8, at: 0 } };
    expect(estimateUntested(withListening).map((e) => e.track)).not.toContain('listening');
  });
});
