/**
 * Small valid packs for unit tests (not bundled: only *.test.ts files import this).
 */
import { Pack, type Pack as PackT } from '../content/schema';

interface FixtureOptions {
  rung: number;
  /** Words taught by one vocabulary lesson on this rung. */
  words?: number;
  /** Grammar points taught by one grammar lesson on this rung. */
  grammar?: number;
  /** Include a vocabulary gate test with this many exercises (vocab section) + 2 Japan questions. */
  gateExercises?: number;
  /** General Japan Notes cards on this rung (culture track, two review questions each). */
  notes?: number;
}

export function fixturePack({ rung, words = 0, grammar = 0, gateExercises = 0, notes = 0 }: FixtureOptions): PackT {
  const r = `r${rung}`;
  const sentences = [`sent-${r}-a`, `sent-${r}-b`];
  const wordIds = Array.from({ length: words }, (_, i) => `word-${r}-${i}`);
  const grammarIds = Array.from({ length: grammar }, (_, i) => `grammar-${r}-${i}`);
  const lessons = [];
  if (words) lessons.push({ id: `lesson-${r}-vocab`, rungId: rung, track: 'vocabulary', title: 'Words', explanation: 'x', itemIds: wordIds, exerciseIds: [], order: 0 });
  if (grammar) lessons.push({ id: `lesson-${r}-grammar`, rungId: rung, track: 'grammar', title: 'Grammar', explanation: 'x', itemIds: grammarIds, exerciseIds: [], order: 1 });
  const exercises = [];
  const tests = [];
  if (gateExercises) {
    for (let i = 0; i < gateExercises; i++) {
      exercises.push({ id: `ex-${r}-gate-${i}`, type: 'recognition', prompt: 'q', answers: ['a'], distractors: ['b'], itemIds: [wordIds[i % wordIds.length]!] });
    }
    for (let i = 0; i < 2; i++) {
      exercises.push({ id: `ex-${r}-japan-${i}`, type: 'recognition', prompt: 'q', answers: ['a'], distractors: ['b'], itemIds: [wordIds[0]!] });
    }
    tests.push({
      id: `test-${r}-vocab-gate`,
      kind: 'gate',
      rungId: rung,
      track: 'vocabulary',
      timeLimitSec: null,
      passRules: {},
      sections: [
        { id: 'vocab', title: 'Vocabulary', skill: 'vocabulary', exerciseIds: exercises.filter((e) => e.id.includes('gate')).map((e) => e.id) },
        { id: 'japan', title: 'Japan', skill: 'japan', exerciseIds: exercises.filter((e) => e.id.includes('japan')).map((e) => e.id) },
      ],
    });
  }
  return Pack.parse({
    schemaVersion: 1,
    packVersion: '0.0.1',
    rung: {
      id: rung,
      title: `Rung ${rung}`,
      jlptLevel: 'N5',
      cefr: { from: 'A1', to: 'A1' },
      lessonIds: lessons.map((l) => l.id),
      gateTestIds: gateExercises ? { vocabulary: `test-${r}-vocab-gate` } : {},
      targets: { kanji: 0, words: 0 },
      canDo: [
        { id: `cando-${r}-vocab`, track: 'vocabulary', text: `Vocabulary can-do ${rung}` },
        { id: `cando-${r}-grammar`, track: 'grammar', text: `Grammar can-do ${rung}` },
        { id: `cando-${r}-kana`, track: 'kana', text: `Kana can-do ${rung}` },
      ],
    },
    lessons,
    words: wordIds.map((id) => ({
      id, kanjiForm: null, kana: 'ことば', romaji: 'kotoba', meanings: ['word'], pos: ['n'],
      pitchPattern: { drop: 3, type: 'odaka' }, jmdictId: null, sentenceIds: sentences, audioRef: `audio/${id}.ogg`,
    })),
    grammar: grammarIds.map((id) => ({ id, pattern: '〜です', meaning: 'is', formation: 'N + です', politeness: ['polite'], sentenceIds: sentences })),
    sentences: sentences.map((id) => ({
      id, ja: 'これはペンです。', furigana: 'これはペンです。', en: 'This is a pen.', politeness: 'polite', audioRef: `audio/${id}.ogg`, source: 'original', sourceId: null,
    })),
    exercises,
    tests,
    japanNotes: Array.from({ length: notes }, (_, i) => ({
      id: `note-${r}-${i}`, track: 'culture', rungId: rung, title: `Note ${i}`, bodyEn: 'Body.', bodyJa: '',
      claims: 'general', sourceUrl: null, asOf: null,
      reviewQuestions: [{ q: 'Q1?', a: 'A1' }, { q: 'Q2?', a: 'A2' }],
    })),
  });
}
