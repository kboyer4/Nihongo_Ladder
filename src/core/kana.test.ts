import { describe, expect, it } from 'vitest';
import { countMorae, isKana, katakanaToHiragana, pitchHighLow, pitchTypeFor, splitMorae } from './kana';

describe('kana helpers', () => {
  it('recognises kana', () => {
    expect(isKana('ひらがな')).toBe(true);
    expect(isKana('カタカナー')).toBe(true);
    expect(isKana('日本')).toBe(false);
    expect(isKana('')).toBe(false);
  });

  it('counts morae: small ya/yu/yo join, small tsu, ん and ー count', () => {
    expect(countMorae('きょう')).toBe(2);
    expect(countMorae('がっこう')).toBe(4);
    expect(countMorae('しんぶん')).toBe(4);
    expect(countMorae('コーヒー')).toBe(4);
    expect(splitMorae('しゅっぱつ')).toEqual(['しゅ', 'っ', 'ぱ', 'つ']);
  });

  it('converts katakana to hiragana', () => {
    expect(katakanaToHiragana('カタカナ と ひらがな')).toBe('かたかな と ひらがな');
  });

  it('names pitch accent types', () => {
    expect(pitchTypeFor(0, 3)).toBe('heiban');
    expect(pitchTypeFor(1, 3)).toBe('atamadaka');
    expect(pitchTypeFor(2, 3)).toBe('nakadaka');
    expect(pitchTypeFor(3, 3)).toBe('odaka');
  });

  it('draws the pitch line including the following particle', () => {
    // さくら (heiban): low-high-high, particle high
    expect(pitchHighLow(0, 3)).toEqual([false, true, true, true]);
    // いのち (atamadaka): high-low-low, particle low
    expect(pitchHighLow(1, 3)).toEqual([true, false, false, false]);
    // おかし (nakadaka, drop 2): low-high-low, particle low
    expect(pitchHighLow(2, 3)).toEqual([false, true, false, false]);
    // おとこ (odaka): low-high-high, particle low
    expect(pitchHighLow(3, 3)).toEqual([false, true, true, false]);
  });
});
