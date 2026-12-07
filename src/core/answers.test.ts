import { describe, expect, it } from 'vitest';
import { checkEnglish, checkJapanese, editDistance, explainKanaMistake, normaliseEn } from './answers';

describe('Japanese answers', () => {
  it('accepts kana for a kanji form and either kana script', () => {
    expect(checkJapanese('おちゃ', ['お茶', 'おちゃ']).verdict).toBe('correct');
    expect(checkJapanese('お茶', ['お茶', 'おちゃ']).verdict).toBe('correct');
    expect(checkJapanese('オチャ', ['お茶', 'おちゃ']).verdict).toBe('correct');
    expect(checkJapanese(' おちゃ。', ['おちゃ']).verdict).toBe('correct');
    expect(checkJapanese('こーひー', ['コーヒー']).verdict).toBe('correct');
  });

  it('gives one wrong kana a "typo?" retry once, then counts it wrong', () => {
    const first = checkJapanese('たべり', ['食べる', 'たべる']);
    expect(first.verdict).toBe('near-miss');
    expect(first.expected).toBe('たべる');
    const second = checkJapanese('たべり', ['食べる', 'たべる'], { allowNearMiss: false });
    expect(second.verdict).toBe('wrong');
    expect(second.reason).toContain('たべる');
  });

  it('does not treat a one-kana word or a different word as a typo', () => {
    expect(checkJapanese('て', ['め']).verdict).toBe('wrong');
    expect(checkJapanese('のみもの', ['たべる']).verdict).toBe('wrong');
    expect(checkJapanese('', ['たべる']).reason).toBe('No answer was given.');
  });

  it('names the rule behind common slips', () => {
    expect(explainKanaMistake('きて', 'きって')?.rule).toMatch(/Small っ/u);
    expect(explainKanaMistake('おばさん', 'おばあさん')?.rule).toMatch(/Long vowels/u);
    expect(explainKanaMistake('ときょ', 'とうきょう')?.rule).toMatch(/Long vowels/u);
    expect(explainKanaMistake('きよう', 'きょう')?.rule).toMatch(/small ゃ, ゅ or ょ/u);
    expect(explainKanaMistake('かっこう', 'がっこう')?.rule).toMatch(/voice/u);
    expect(explainKanaMistake('はなじ', 'はなぢ')?.rule).toMatch(/ぢ and づ/u);
    expect(explainKanaMistake('ねこ', 'いぬ')).toBeNull();
    const wrong = checkJapanese('きて', ['切手', 'きって'], { allowNearMiss: false });
    expect(wrong.rule).toMatch(/Small っ/u);
  });
});

describe('English answers', () => {
  it('ignores "to", articles, case and notes in brackets', () => {
    expect(normaliseEn('To Eat!')).toBe('eat');
    expect(checkEnglish('eat', ['to eat']).verdict).toBe('correct');
    expect(checkEnglish('the rain', ['rain (weather)']).verdict).toBe('correct');
    expect(checkEnglish('rainfall', ['rain; rainfall']).verdict).toBe('correct');
  });

  it('forgives small typos in longer words only', () => {
    expect(checkEnglish('libary', ['library']).verdict).toBe('correct');
    expect(checkEnglish('cat', ['car']).verdict).toBe('wrong');
    expect(checkEnglish('dog', ['cat']).reason).toContain('mark it right');
  });

  it('measures edit distance by character', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('たべる', 'たべり')).toBe(1);
  });
});
