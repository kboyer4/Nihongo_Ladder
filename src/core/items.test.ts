import { describe, expect, it } from 'vitest';
import { Pack } from '../content/schema';
import { buildLookup, checkAnswer, describeItem, freshExamples, furiganaReading, furiganaText, promptFor } from './items';
import { fixturePack } from './testPacks';

const base = fixturePack({ rung: 2, words: 1, grammar: 2 });
const pack = Pack.parse({
  ...base,
  kana: [{ id: 'kana-3057', char: 'し', romaji: 'shi', type: 'hiragana', audioRef: 'audio/kana/3057.ogg' }],
  kanji: [{ id: 'kanji-8336', char: '茶', meanings: ['tea'], onyomi: ['チャ'], kunyomi: [], strokeCount: 9, strokeSvgRef: 'dict/strokes.json', exampleWordIds: ['word-ocha'] }],
  words: [
    ...base.words,
    {
      id: 'word-ocha', kanjiForm: 'お茶', kana: 'おちゃ', romaji: 'ocha', meanings: ['tea', 'green tea'], pos: ['n'],
      pitchPattern: { drop: 0, type: 'heiban' }, jmdictId: 1, sentenceIds: ['sent-tea-1', 'sent-tea-2'], audioRef: 'audio/word-ocha.ogg',
    },
  ],
  sentences: [
    ...base.sentences,
    { id: 'sent-tea-1', ja: 'お茶を飲みます。', furigana: 'お茶[ちゃ]を 飲[の]みます。', en: 'I drink tea.', politeness: 'polite', audioRef: 'audio/s1.ogg', source: 'original', sourceId: null },
    { id: 'sent-tea-2', ja: 'お茶をどうぞ。', furigana: 'お茶[ちゃ]をどうぞ。', en: 'Have some tea.', politeness: 'polite', audioRef: 'audio/s2.ogg', source: 'original', sourceId: null },
    { id: 'sent-tea-3', ja: '冷たいお茶が好きだ。', furigana: '冷[つめ]たいお茶[ちゃ]が 好[す]きだ。', en: 'I like cold tea.', politeness: 'casual', audioRef: 'audio/s3.ogg', source: 'original', sourceId: null },
  ],
  exercises: [
    { id: 'ex-cloze-1', type: 'cloze', prompt: 'これはペン＿＿。', answers: ['です'], distractors: ['ます', 'だ'], itemIds: ['grammar-r2-0'], explanation: 'です follows a noun in polite speech.' },
  ],
  japanNotes: [
    { id: 'note-x', track: 'etiquette', rungId: 2, title: 'Shoes', bodyEn: 'x', bodyJa: '', claims: 'general', sourceUrl: null, asOf: null,
      reviewQuestions: [{ q: 'Where do you take shoes off?', a: 'genkan', accept: ['玄関', 'げんかん', 'the entrance'] }, { q: 'Slippers in the toilet?', a: 'toilet slippers' }] },
  ],
});
const L = buildLookup([pack]);
const card = (id: string, reps = 0) => ({ id, itemId: id.slice(0, id.indexOf(':')), cardType: id.slice(id.indexOf(':') + 1), reps });

describe('prompts per card type', () => {
  it('kana: read the character (romaji, either spelling) and type what you hear', () => {
    const p = promptFor(card('kana-3057:char-to-sound'), L)!;
    expect(checkAnswer(p, 'shi').verdict).toBe('correct');
    expect(checkAnswer(p, 'si').verdict).toBe('correct');
    expect(checkAnswer(p, 'su').reason).toContain('“shi”');
    const a = promptFor(card('kana-3057:audio-to-kana'), L)!;
    expect(a.mode === 'type' && a.shown.audioRef).toBe('audio/kana/3057.ogg');
    expect(checkAnswer(a, 'shi').verdict).toBe('correct');
  });

  it('kanji: meaning, and reading inside a real word', () => {
    expect(checkAnswer(promptFor(card('kanji-8336:meaning'), L)!, 'tea').verdict).toBe('correct');
    const r = promptFor(card('kanji-8336:reading-in-word'), L)!;
    expect(r.mode === 'type' && r.shown.big).toBe('お茶');
    expect(r.mode === 'type' && r.shown.highlight).toBe('茶');
    expect(checkAnswer(r, 'ocha').verdict).toBe('correct');
  });

  it('words: both directions, kana or kanji accepted, romaji converted', () => {
    expect(checkAnswer(promptFor(card('word-ocha:ja-en'), L)!, 'green tea').verdict).toBe('correct');
    const p = promptFor(card('word-ocha:en-ja'), L)!;
    expect(checkAnswer(p, 'お茶').verdict).toBe('correct');
    expect(checkAnswer(p, 'おちゃ').verdict).toBe('correct');
    expect(checkAnswer(p, 'ocha').verdict).toBe('correct');
    expect(checkAnswer(p, 'ochi').verdict).toBe('near-miss');
    expect(checkAnswer(p, 'ochi', { allowNearMiss: false }).verdict).toBe('wrong');
  });

  it('grammar: cloze from exercises, build from example sentences, pick among look-alikes', () => {
    const cloze = promptFor(card('grammar-r2-0:cloze'), L)!;
    expect(cloze.mode).toBe('choice');
    expect(cloze.mode === 'choice' && cloze.choices.sort()).toEqual(['だ', 'です', 'ます']);
    const wrong = checkAnswer(cloze, 'ます');
    expect(wrong.verdict).toBe('wrong');
    expect(wrong.rule).toContain('です follows a noun');
    const build = promptFor(card('grammar-r2-1:build'), L)!;
    expect(build.mode === 'type' && build.shown.big).toBe('This is a pen.');
    expect(checkAnswer(build, 'これはペンです').verdict).toBe('correct');
    // Both fixture points share one pattern, so there is no look-alike to choose from: type it.
    const pick = promptFor(card('grammar-r2-1:pick-pattern'), L)!;
    expect(pick.mode).toBe('type');
    expect(checkAnswer(pick, 'です').verdict).toBe('correct');
  });

  it('Japan facts: any accepted answer, Japanese or English', () => {
    const p = promptFor(card('note-x:q0'), L)!;
    expect(checkAnswer(p, 'げんかん').verdict).toBe('correct');
    expect(checkAnswer(p, '玄関').verdict).toBe('correct');
    expect(promptFor(card('note-x:q5'), L)).toBeNull();
  });

  it('returns null for items no longer in the content', () => {
    expect(promptFor(card('word-gone:ja-en'), L)).toBeNull();
  });
});

describe('furigana and item summaries', () => {
  it('reads bracket furigana', () => {
    expect(furiganaText('お茶[ちゃ]を 飲[の]みます。')).toBe('お茶を 飲みます。');
    expect(furiganaReading('お茶[ちゃ]を 飲[の]みます。')).toBe('おちゃを のみます。');
  });

  it('describes a word with pitch, politeness and examples, and finds fresh examples', () => {
    const d = describeItem('word-ocha', L)!;
    expect(d.reading).toBe('おちゃ');
    expect(d.pitch).toEqual({ kana: 'おちゃ', drop: 0 });
    expect(d.politeness).toEqual(['polite']);
    expect(d.sentences).toHaveLength(2);
    expect(freshExamples('word-ocha', L).map((s) => s.id)).toEqual(['sent-tea-3']);
  });
});
