import { describe, expect, it } from 'vitest';
import { convertRomaji, romajiToKana } from './romaji';

describe('romaji to kana', () => {
  it.each([
    ['ocha', 'おちゃ'],
    ['konnichiha', 'こんにちは'],
    ['konnnichiha', 'こんにちは'],
    ['tan\'i', 'たんい'],
    ['shinbun', 'しんぶん'],
    ['sinbun', 'しんぶん'],
    ['kitte', 'きって'],
    ['matcha', 'まっちゃ'],
    ['gakkou', 'がっこう'],
    ['toukyou', 'とうきょう'],
    ['tsukue', 'つくえ'],
    ['tukue', 'つくえ'],
    ['fujisan', 'ふじさん'],
    ['huzisan', 'ふじさん'],
    ['jisho', 'じしょ'],
    ['zyugyou', 'じゅぎょう'],
    ['onna', 'おんな'],
    ['hon', 'ほん'],
    ['kin\'en', 'きんえん'],
    ['xtu', 'っ'],
    ['ra-men', 'らーめん'],
    ['watashiha,', 'わたしは、'],
    ['wo', 'を'],
    ['thi-', 'てぃー'],
  ])('%s → %s', (romaji, kana) => {
    expect(romajiToKana(romaji)).toBe(kana);
  });

  it('keeps unfinished letters pending while typing', () => {
    expect(convertRomaji('ky')).toEqual({ kana: '', pending: 'ky' });
    expect(convertRomaji('tak')).toEqual({ kana: 'た', pending: 'k' });
    expect(convertRomaji('hon')).toEqual({ kana: 'ほ', pending: 'n' });
    expect(convertRomaji('hon', { final: true })).toEqual({ kana: 'ほん', pending: '' });
  });

  it('writes katakana on request and passes kana and kanji through', () => {
    expect(romajiToKana('ko-hi-', true)).toBe('コーヒー');
    expect(romajiToKana('お茶wo')).toBe('お茶を');
    expect(romajiToKana('KAMI')).toBe('かみ');
  });
});
