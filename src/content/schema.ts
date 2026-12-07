/**
 * The one Zod schema for curriculum content (Architecture rule 5).
 * Content packs are versioned JSON, one per rung, validated before the app will load them.
 * Content and progress are joined only by these stable ids.
 */
import { z } from 'zod';
import { countMorae, isKana, pitchTypeFor } from '../core/kana';

export const CONTENT_SCHEMA_VERSION = 1;

// ---------------------------------------------------------------------------
// Shared enums
// ---------------------------------------------------------------------------

/** The eight language skill tracks. Every lesson belongs to exactly one. */
export const SKILL_TRACKS = [
  'kana',
  'kanji',
  'vocabulary',
  'grammar',
  'listening',
  'speaking',
  'reading',
  'writing',
] as const;
export const SkillTrack = z.enum(SKILL_TRACKS);
export type SkillTrack = z.infer<typeof SkillTrack>;

/** The seven tracks that are placed and climb their own ladder (kana is a quick check). */
export const PLACED_TRACKS = [
  'kanji',
  'vocabulary',
  'grammar',
  'listening',
  'speaking',
  'reading',
  'writing',
] as const satisfies readonly SkillTrack[];
export type PlacedTrack = (typeof PLACED_TRACKS)[number];

/** The six Japan knowledge tracks. */
export const JAPAN_TRACKS = ['culture', 'etiquette', 'law', 'history', 'dailyLife', 'society'] as const;
export const JapanTrack = z.enum(JAPAN_TRACKS);
export type JapanTrack = z.infer<typeof JapanTrack>;

export const JLPT_LEVELS = ['pre-N5', 'N5', 'N4', 'N3', 'N2', 'N1', 'beyond-N1'] as const;
export const JlptLevel = z.enum(JLPT_LEVELS);

export const CEFR_LEVELS = ['pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const CefrLevel = z.enum(CEFR_LEVELS);
export type CefrLevel = z.infer<typeof CefrLevel>;

export const Politeness = z.enum(['casual', 'polite', 'honorific', 'humble']);
export type Politeness = z.infer<typeof Politeness>;

/** Non-standard speech is always marked (Content rule 3). */
export const SpeechMark = z.enum([
  'dialect-kansai',
  'dialect-other',
  'slang',
  'gendered-masculine',
  'gendered-feminine',
  'archaic',
  'classical',
]);

export const RungId = z.number().int().min(1).max(12);

const nonEmpty = z.string().trim().min(1);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, 'expected a date as YYYY-MM-DD');
const assetRef = z
  .string()
  .regex(/^[a-z0-9][a-z0-9/_.-]*\.(ogg|opus|mp3|wav|svg|json)$/u, 'expected a relative asset path such as audio/word-1234.ogg');

/** Stable ids are prefixed by entity type so a reference can never point at the wrong kind. */
const idOf = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}-[a-z0-9][a-z0-9-]*$`, 'u'), `expected an id like "${prefix}-..."`);

export const ids = {
  lesson: idOf('lesson'),
  kana: idOf('kana'),
  kanji: idOf('kanji'),
  word: idOf('word'),
  grammar: idOf('grammar'),
  sentence: idOf('sent'),
  note: idOf('note'),
  exercise: idOf('ex'),
  test: idOf('test'),
  canDo: idOf('cando'),
};

/** Any id an item list may point at (lessons teach these; exercises test these). */
export const ItemId = z
  .string()
  .regex(/^(kana|kanji|word|grammar|sent|note)-[a-z0-9][a-z0-9-]*$/u, 'expected an item id (kana-, kanji-, word-, grammar-, sent- or note-...)');

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export const Kana = z.object({
  id: ids.kana,
  char: z.string().refine(isKana, 'char must be kana'),
  romaji: z.string().regex(/^[a-z'-]+$/u),
  type: z.enum(['hiragana', 'katakana']),
  strokeSvgRef: assetRef.optional(),
  audioRef: assetRef,
});

export const Kanji = z.object({
  id: ids.kanji,
  char: z.string().regex(/^\p{Script=Han}$/u, 'char must be a single kanji'),
  meanings: z.array(nonEmpty).min(1),
  onyomi: z.array(z.string().refine(isKana)).default([]),
  kunyomi: z.array(z.string().regex(/^[\p{Script=Hiragana}.-]+$/u)).default([]),
  components: z.array(z.string()).default([]),
  strokeCount: z.number().int().min(1).max(40),
  strokeSvgRef: assetRef,
  /** Kanji are always taught inside words, never readings in isolation. */
  exampleWordIds: z.array(ids.word).min(1),
  /** Memory aid shown for tough items (leeches). */
  mnemonic: z.string().optional(),
});

export const PitchPattern = z.object({
  /** Mora after which the pitch drops; 0 = no drop (heiban). */
  drop: z.number().int().min(0),
  type: z.enum(['heiban', 'atamadaka', 'nakadaka', 'odaka']),
});

export const Word = z
  .object({
    id: ids.word,
    /** Null for words normally written in kana only. */
    kanjiForm: z.string().min(1).nullable(),
    kana: z.string().refine(isKana, 'kana must be hiragana or katakana'),
    romaji: z.string().regex(/^[a-z' -]+$/u),
    meanings: z.array(nonEmpty).min(1),
    pos: z.array(nonEmpty).min(1),
    pitchPattern: PitchPattern,
    jmdictId: z.number().int().positive().nullable(),
    /** Every word has two or more example sentences with audio and politeness. */
    sentenceIds: z.array(ids.sentence).min(2),
    audioRef: assetRef,
    marks: z.array(SpeechMark).default([]),
    /** Memory aid shown for tough items (leeches). */
    mnemonic: z.string().optional(),
  })
  .superRefine((w, ctx) => {
    const morae = countMorae(w.kana);
    if (w.pitchPattern.drop > morae) {
      ctx.addIssue({ code: 'custom', path: ['pitchPattern', 'drop'], message: `drop ${w.pitchPattern.drop} is past the last mora (${morae})` });
    } else if (pitchTypeFor(w.pitchPattern.drop, morae) !== w.pitchPattern.type) {
      ctx.addIssue({
        code: 'custom',
        path: ['pitchPattern', 'type'],
        message: `drop ${w.pitchPattern.drop} on ${morae} morae is ${pitchTypeFor(w.pitchPattern.drop, morae)}, not ${w.pitchPattern.type}`,
      });
    }
  });

export const GrammarPoint = z.object({
  id: ids.grammar,
  pattern: nonEmpty,
  meaning: nonEmpty,
  formation: nonEmpty,
  politeness: z.array(Politeness).min(1),
  notes: z.string().default(''),
  /** Look-alike patterns shown in the "similar patterns" panel. */
  contrastWithIds: z.array(ids.grammar).default([]),
  sentenceIds: z.array(ids.sentence).min(2),
  marks: z.array(SpeechMark).default([]),
  /** Memory aid shown for tough items (leeches). */
  mnemonic: z.string().optional(),
});

export const Sentence = z
  .object({
    id: ids.sentence,
    ja: nonEmpty,
    /** Furigana in bracket form: 日本[にほん]に 行[い]きます */
    furigana: nonEmpty,
    en: nonEmpty,
    politeness: Politeness,
    audioRef: assetRef,
    source: z.enum(['original', 'tatoeba']),
    sourceId: z.string().nullable(),
    marks: z.array(SpeechMark).default([]),
  })
  .superRefine((s, ctx) => {
    if (s.source === 'tatoeba' && !s.sourceId) {
      ctx.addIssue({ code: 'custom', path: ['sourceId'], message: 'Tatoeba sentences need their Tatoeba sentence id' });
    }
  });

export const ReviewQuestion = z.object({
  q: nonEmpty,
  a: nonEmpty,
  /** Other accepted answers (e.g. kana and kanji forms). */
  accept: z.array(nonEmpty).default([]),
});

export const Perspective = z.object({ label: nonEmpty, summary: nonEmpty, sourceUrl: z.url() });

export const JapanNote = z
  .object({
    id: ids.note,
    track: JapanTrack,
    rungId: RungId,
    title: nonEmpty,
    bodyEn: z.string(),
    bodyJa: z.string(),
    keyTermIds: z.array(ids.word).default([]),
    /** What kind of facts the card states. Law, rules and statistics must be sourced and dated. */
    claims: z.enum(['general', 'law', 'rules', 'statistics']),
    sourceUrl: z.url().nullable(),
    asOf: isoDate.nullable(),
    reviewQuestions: z.array(ReviewQuestion).min(2).max(3),
    timelineYear: z.number().int().optional(),
    prefecture: z.string().optional(),
    /** Contested history is shown from several documented perspectives, labelled as such. */
    perspectives: z.array(Perspective).optional(),
  })
  .superRefine((n, ctx) => {
    if (n.track === 'law' && n.claims === 'general') {
      ctx.addIssue({ code: 'custom', path: ['claims'], message: 'law-track cards must declare law, rules or statistics claims' });
    }
    if (n.claims !== 'general') {
      if (!n.sourceUrl) ctx.addIssue({ code: 'custom', path: ['sourceUrl'], message: `${n.claims} cards need a source URL` });
      if (!n.asOf) ctx.addIssue({ code: 'custom', path: ['asOf'], message: `${n.claims} cards need an as-of date` });
    }
    if (n.track === 'history' && n.timelineYear === undefined) {
      ctx.addIssue({ code: 'custom', path: ['timelineYear'], message: 'history cards attach to the timeline and need timelineYear' });
    }
    if (n.perspectives && n.perspectives.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['perspectives'], message: 'contested topics need at least two perspectives' });
    }
    if (!n.bodyEn.trim() && !n.bodyJa.trim()) {
      ctx.addIssue({ code: 'custom', path: ['bodyEn'], message: 'a card needs a body in English, Japanese or both' });
    }
  });

export const EXERCISE_TYPES = [
  'recognition',
  'typing',
  'listening',
  'cloze',
  'sentence-building',
  'conjugation',
  'error-spotting',
  'translation',
  'pattern-choice',
  'comprehension',
  'dictation',
  'shadowing',
  'stroke-tracing',
  'free-writing',
] as const;

export const Exercise = z
  .object({
    id: ids.exercise,
    type: z.enum(EXERCISE_TYPES),
    prompt: nonEmpty,
    answers: z.array(nonEmpty),
    distractors: z.array(nonEmpty).default([]),
    itemIds: z.array(ItemId).min(1),
    /** Shown with a wrong answer: mistakes come with the reason and the rule. */
    explanation: z.string().default(''),
    audioRef: assetRef.optional(),
  })
  .superRefine((e, ctx) => {
    const openEnded = e.type === 'free-writing' || e.type === 'shadowing' || e.type === 'stroke-tracing';
    if (!openEnded && e.answers.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['answers'], message: `${e.type} exercises need at least one answer` });
    }
    const overlap = e.distractors.filter((d) => e.answers.includes(d));
    if (overlap.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['distractors'], message: `distractor is also an answer: ${overlap.join(', ')}` });
    }
  });

export const TestSection = z.object({
  id: nonEmpty,
  title: nonEmpty,
  skill: z.union([SkillTrack, z.literal('japan')]),
  timeLimitSec: z.number().int().positive().optional(),
  exerciseIds: z.array(ids.exercise).min(1),
});

export const Test = z.object({
  id: ids.test,
  kind: z.enum(['placement', 'gate', 'mock']),
  rungId: RungId,
  /** Placement and gate tests are per track; mock exams cover every skill. */
  track: SkillTrack.nullable(),
  sections: z.array(TestSection).min(1),
  timeLimitSec: z.number().int().positive().nullable(),
  passRules: z.object({
    /** Overrides tuning.gates.passMark when set. */
    passMark: z.number().min(0).max(1).optional(),
    perSectionMin: z.number().min(0).max(1).optional(),
  }),
});

export const Lesson = z.object({
  id: ids.lesson,
  rungId: RungId,
  track: SkillTrack,
  title: nonEmpty,
  /** Reviewed Markdown; Sensei never generates lesson explanations live. */
  explanation: nonEmpty,
  itemIds: z.array(ItemId),
  exerciseIds: z.array(ids.exercise),
  order: z.number().int().min(0),
});

export const CanDo = z.object({
  id: ids.canDo,
  track: SkillTrack,
  text: nonEmpty,
});

export const Rung = z.object({
  id: RungId,
  title: nonEmpty,
  jlptLevel: JlptLevel,
  /** Lowest and highest CEFR level this rung spans, e.g. A2 to B1. */
  cefr: z.object({ from: CefrLevel, to: CefrLevel }),
  lessonIds: z.array(ids.lesson),
  /** One gate test per skill track that has lessons on this rung. */
  gateTestIds: z.partialRecord(SkillTrack, ids.test),
  /** Cumulative targets; tuning values, not rules. */
  targets: z.object({ kanji: z.number().int().min(0), words: z.number().int().min(0) }),
  canDo: z.array(CanDo),
});

export const Pack = z.object({
  schemaVersion: z.literal(CONTENT_SCHEMA_VERSION),
  /** Semantic version of this pack's content. */
  packVersion: z.string().regex(/^\d+\.\d+\.\d+$/u),
  rung: Rung,
  lessons: z.array(Lesson).default([]),
  kana: z.array(Kana).default([]),
  kanji: z.array(Kanji).default([]),
  words: z.array(Word).default([]),
  grammar: z.array(GrammarPoint).default([]),
  sentences: z.array(Sentence).default([]),
  japanNotes: z.array(JapanNote).default([]),
  exercises: z.array(Exercise).default([]),
  tests: z.array(Test).default([]),
});

export type Pack = z.infer<typeof Pack>;
export type Lesson = z.infer<typeof Lesson>;
export type KanaItem = z.infer<typeof Kana>;
export type KanjiItem = z.infer<typeof Kanji>;
export type Word = z.infer<typeof Word>;
export type GrammarPoint = z.infer<typeof GrammarPoint>;
export type Sentence = z.infer<typeof Sentence>;
export type JapanNote = z.infer<typeof JapanNote>;
export type Exercise = z.infer<typeof Exercise>;
export type Test = z.infer<typeof Test>;
export type Rung = z.infer<typeof Rung>;

// ---------------------------------------------------------------------------
// SOURCES.json: every dataset, voice and model with its license and version
// ---------------------------------------------------------------------------

export const SourceEntry = z.object({
  id: nonEmpty,
  name: nonEmpty,
  usedFor: nonEmpty,
  license: nonEmpty,
  licenseUrl: z.url().nullable(),
  homepage: z.url().nullable(),
  version: nonEmpty,
  retrieved: isoDate.nullable(),
  /** Credit line the Sources screen must show verbatim. */
  credit: nonEmpty,
  kind: z.enum(['dataset', 'voice', 'model', 'library', 'engine']),
});

export const SourcesFile = z.object({
  schemaVersion: z.literal(1),
  sources: z.array(SourceEntry).min(1),
});
export type SourceEntry = z.infer<typeof SourceEntry>;

// ---------------------------------------------------------------------------
// Placement banks: content/placement/<track>.json
// Multiple-choice questions tagged with the rung whose material they test.
// ---------------------------------------------------------------------------

export const PlacementItem = z
  .object({
    id: z.string().regex(/^place-[a-z]+-[a-z0-9-]+$/u, 'expected an id like "place-<track>-..."'),
    rung: RungId,
    prompt: nonEmpty,
    /** Optional Japanese shown large above the prompt (a word, a kanji, a sentence with a blank). */
    ja: z.string().optional(),
    choices: z.array(nonEmpty).min(2).max(6),
    /** Index into choices. */
    answer: z.number().int().min(0),
    /** Shown after answering: the reason and the rule. */
    explanation: z.string().default(''),
  })
  .superRefine((it, ctx) => {
    if (it.answer >= it.choices.length) ctx.addIssue({ code: 'custom', path: ['answer'], message: 'answer index is past the last choice' });
    if (new Set(it.choices).size !== it.choices.length) ctx.addIssue({ code: 'custom', path: ['choices'], message: 'choices repeat' });
  });

export const PlacementBank = z
  .object({
    schemaVersion: z.literal(1),
    track: z.enum(PLACED_TRACKS),
    /** "generated" from dictionary data by a script, or "written" by hand and reviewed. */
    origin: z.enum(['generated', 'written']),
    note: z.string().default(''),
    items: z.array(PlacementItem).min(1),
  })
  .superRefine((b, ctx) => {
    const seen = new Set<string>();
    b.items.forEach((it, i) => {
      if (seen.has(it.id)) ctx.addIssue({ code: 'custom', path: ['items', i, 'id'], message: `duplicate id ${it.id}` });
      seen.add(it.id);
      if (!it.id.startsWith(`place-${b.track}-`)) ctx.addIssue({ code: 'custom', path: ['items', i, 'id'], message: `ids in the ${b.track} bank start with place-${b.track}-` });
    });
  });

export type PlacementItem = z.infer<typeof PlacementItem>;
export type PlacementBank = z.infer<typeof PlacementBank>;
