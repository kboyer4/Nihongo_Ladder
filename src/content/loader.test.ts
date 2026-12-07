import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatPackError, loadPacks, validatePack } from './loader';

const root = join(__dirname, '..', '..');
const rung1 = JSON.parse(readFileSync(join(root, 'content', 'rung-01', 'pack.json'), 'utf8'));
const clone = <T>(v: T): T => structuredClone(v);

const sentence = (id: string, politeness = 'polite') => ({
  id, ja: '日本に行きます。', furigana: '日本[にほん]に 行[い]きます。', en: 'I will go to Japan.',
  politeness, audioRef: `audio/${id}.ogg`, source: 'original', sourceId: null,
});

const word = (over: Record<string, unknown> = {}) => ({
  id: 'word-1582710', kanjiForm: '日本', kana: 'にほん', romaji: 'nihon', meanings: ['Japan'], pos: ['n'],
  pitchPattern: { drop: 2, type: 'nakadaka' }, jmdictId: 1582710,
  sentenceIds: ['sent-t1', 'sent-t2'], audioRef: 'audio/word-1582710.ogg', ...over,
});

function withWord(over: Record<string, unknown> = {}) {
  const p = clone(rung1);
  p.sentences = [sentence('sent-t1'), sentence('sent-t2')];
  p.words = [word(over)];
  return p;
}

function errorsOf(raw: unknown) {
  const r = validatePack('test.json', raw);
  return r.ok ? [] : r.errors.map(formatPackError);
}

describe('content pack validation', () => {
  it('accepts the shipped rung 1 pack', () => {
    expect(errorsOf(rung1)).toEqual([]);
  });

  it('accepts a pack with a correctly described word', () => {
    expect(errorsOf(withWord())).toEqual([]);
  });

  it('rejects text that is not JSON, with a clear message', () => {
    const errs = errorsOf('{ "schemaVersion": 1, ');
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/^test\.json → \(root\): not valid JSON/u);
  });

  it('rejects an unknown schema version', () => {
    const p = clone(rung1);
    p.schemaVersion = 2;
    expect(errorsOf(p).join('\n')).toMatch(/schemaVersion/u);
  });

  it('names the exact path of a bad field', () => {
    const p = withWord({ pitchPattern: { drop: 2, type: 'heiban' } });
    expect(errorsOf(p)).toEqual(['test.json → words[0].pitchPattern.type: drop 2 on 3 morae is nakadaka, not heiban']);
  });

  it('requires two example sentences per word', () => {
    expect(errorsOf(withWord({ sentenceIds: ['sent-t1'] })).join('\n')).toMatch(/words\[0\]\.sentenceIds/u);
  });

  it('requires kana readings to be kana', () => {
    expect(errorsOf(withWord({ kana: 'nihon' })).join('\n')).toMatch(/words\[0\]\.kana: kana must be hiragana or katakana/u);
  });

  it('requires politeness on every sentence', () => {
    const p = withWord();
    delete p.sentences[0].politeness;
    expect(errorsOf(p).join('\n')).toMatch(/sentences\[0\]\.politeness/u);
  });

  it('requires a source and date on law, rules and statistics cards', () => {
    const p = clone(rung1);
    p.japanNotes[0].claims = 'law';
    const errs = errorsOf(p).join('\n');
    expect(errs).toMatch(/sourceUrl: law cards need a source URL/u);
    expect(errs).toMatch(/asOf: law cards need an as-of date/u);
  });

  it('requires law-track cards to declare their claims', () => {
    const p = clone(rung1);
    p.japanNotes[0].track = 'law';
    expect(errorsOf(p).join('\n')).toMatch(/law-track cards must declare/u);
  });

  it('requires history cards to sit on the timeline', () => {
    const p = clone(rung1);
    p.japanNotes[0].track = 'history';
    expect(errorsOf(p).join('\n')).toMatch(/timelineYear/u);
  });

  it('rejects ids with the wrong prefix', () => {
    const p = clone(rung1);
    p.lessons[0].itemIds.push('word-unknown', 'oops');
    expect(errorsOf(p).join('\n')).toMatch(/lessons\[0\]\.itemIds\[6\]: expected an item id/u);
  });

  it('rejects a lesson that is not listed on its rung', () => {
    const p = clone(rung1);
    p.rung.lessonIds = [];
    expect(errorsOf(p)).toEqual(['test.json → lessons[0]: lesson lesson-r1-kana-vowels is not listed in rung.lessonIds']);
  });

  it('rejects a distractor that is also an answer', () => {
    const p = clone(rung1);
    p.exercises[0].distractors.push('え');
    expect(errorsOf(p).join('\n')).toMatch(/distractor is also an answer: え/u);
  });
});

describe('pack sets', () => {
  it('loads good packs and refuses a malformed one with a readable error', () => {
    const broken = clone(rung1);
    broken.rung.id = 2;
    broken.rung.lessonIds = [];
    broken.lessons = [];
    broken.kana = [];
    broken.japanNotes = [];
    broken.exercises = [];
    broken.rung.canDo = [];
    broken.rung.title = '';
    const { packs, errors } = loadPacks([
      { source: 'rung-01', raw: rung1 },
      { source: 'rung-02', raw: broken },
    ]);
    expect(packs.map((p) => p.rung.id)).toEqual([1]);
    expect(errors.map(formatPackError)).toEqual(['rung-02 → rung.title: Too small: expected string to have >=1 characters']);
  });

  it('refuses packs with dangling references and duplicate ids', () => {
    const p = clone(rung1);
    p.lessons[0].exerciseIds.push('ex-missing');
    const { packs, errors } = loadPacks([{ source: 'a', raw: p }]);
    expect(packs).toEqual([]);
    expect(errors.map(formatPackError)).toEqual(['a → lessons[0].exerciseIds[2]: unknown id ex-missing']);

    const dup = clone(rung1);
    dup.rung.id = 2;
    dup.lessons.forEach((l: { rungId: number }) => (l.rungId = 2));
    dup.japanNotes.forEach((n: { rungId: number }) => (n.rungId = 2));
    const r2 = loadPacks([{ source: 'a', raw: rung1 }, { source: 'b', raw: dup }]);
    expect(r2.packs.map((x) => x.rung.id)).toEqual([1]);
    expect(r2.errors.some((e) => /duplicate id lesson-r1-kana-vowels \(also in a\)/u.test(e.message))).toBe(true);
  });

  it('refuses a pack whose references only resolve into a refused pack', () => {
    const base = clone(rung1);
    const dependant = clone(rung1);
    dependant.rung.id = 2;
    dependant.rung.lessonIds = ['lesson-r2-x'];
    dependant.rung.canDo = [];
    dependant.kana = [];
    dependant.japanNotes = [];
    dependant.exercises = [];
    dependant.lessons = [{ ...rung1.lessons[0], id: 'lesson-r2-x', rungId: 2, exerciseIds: [] }];
    base.rung.title = ''; // invalid: refused on its own
    const { packs } = loadPacks([{ source: 'a', raw: base }, { source: 'b', raw: dependant }]);
    expect(packs).toEqual([]);
  });
});
