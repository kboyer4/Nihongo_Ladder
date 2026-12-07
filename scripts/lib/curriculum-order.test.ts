import { describe, expect, it } from 'vitest';
import { orderKanji, orderWords, rungForIndex } from './curriculum-order';

const targets = [0, 2, 4, 6]; // rung 1: none, rung 2: 0-1, rung 3: 2-3, rung 4: 4-5

describe('curriculum order', () => {
  it('splits a sequence at cumulative targets', () => {
    expect([0, 1, 2, 3, 5, 9].map((i) => rungForIndex(i, targets))).toEqual([2, 2, 3, 3, 4, 4]);
  });

  it('orders kanji by old JLPT level, then frequency', () => {
    const k = orderKanji(
      [
        { char: '党', jlptOld: 2, freq: 30, strokeCount: 10 },
        { char: '七', jlptOld: 4, freq: 400, strokeCount: 2 },
        { char: '日', jlptOld: 4, freq: 1, strokeCount: 4 },
        { char: '亜', jlptOld: null, freq: null, strokeCount: 7 },
      ],
      targets,
    );
    expect(k.map((x) => [x.char, x.rung])).toEqual([['日', 2], ['七', 2], ['党', 3], ['亜', 3]]);
  });

  it('places words by the better frequency, never before their kanji', () => {
    const kanjiRung = new Map([['日', 2], ['本', 2], ['虐', 4], ['殺', 3]]);
    const words = orderWords(
      [
        { written: '虐殺', newsRank: 0, novelCount: null }, // frequent in news, but its kanji come late
        { written: '日本', newsRank: 1, novelCount: 50 },
        { written: 'ありがとう', newsRank: 900, novelCount: 1000 }, // rare in news, common in novels
        { written: 'これ', newsRank: 3, novelCount: 10 },
      ],
      kanjiRung,
      [2, 4, 6, 8],
    );
    expect(words.map((w) => [w.written, w.rung])).toEqual([['ありがとう', 1], ['日本', 2], ['これ', 2], ['虐殺', 4]]);
  });
});
