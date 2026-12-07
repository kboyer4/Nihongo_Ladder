import { describe, expect, it } from 'vitest';
import { normaliseTrackRungs, overallRung } from './ladder';

describe('ladder position', () => {
  it('defaults every track to rung 1', () => {
    expect(Object.values(normaliseTrackRungs({}))).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it('ignores invalid stored values', () => {
    const r = normaliseTrackRungs({ kanji: 0, grammar: 13, reading: 2.5, vocabulary: '6', listening: 7 });
    expect(r).toMatchObject({ kanji: 1, grammar: 1, reading: 1, vocabulary: 1, listening: 7 });
  });

  it('uses the lowest track as the overall rung', () => {
    const r = normaliseTrackRungs({ kanji: 2, vocabulary: 6, grammar: 7, listening: 6, speaking: 7, reading: 2, writing: 3 });
    expect(overallRung(r)).toBe(2);
  });
});
