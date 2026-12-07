/**
 * What each card asks (Spaced repetition: card types) and how its answer is checked.
 * Pure data in, pure data out, so the review screen only draws what this decides.
 */
import type { Exercise, GrammarPoint, JapanNote, KanaItem, KanjiItem, Lesson, Pack, Sentence, Word } from '../content/schema';
import { checkEnglish, checkJapanese, type Check } from './answers';
import { itemKind } from './cards';
import { katakanaToHiragana } from './kana';
import { romajiToKana } from './romaji';
import { hashUnit } from './verify';

export interface ItemLookup {
  kana: Map<string, KanaItem>;
  kanji: Map<string, KanjiItem>;
  words: Map<string, Word>;
  grammar: Map<string, GrammarPoint>;
  sentences: Map<string, Sentence>;
  notes: Map<string, JapanNote>;
  exercises: Map<string, Exercise>;
  lessons: Map<string, Lesson>;
  /** Exercises that test each item. */
  exercisesByItem: Map<string, Exercise[]>;
}

export function buildLookup(packs: readonly Pack[]): ItemLookup {
  const L: ItemLookup = {
    kana: new Map(), kanji: new Map(), words: new Map(), grammar: new Map(), sentences: new Map(),
    notes: new Map(), exercises: new Map(), lessons: new Map(), exercisesByItem: new Map(),
  };
  for (const p of packs) {
    for (const x of p.kana) L.kana.set(x.id, x);
    for (const x of p.kanji) L.kanji.set(x.id, x);
    for (const x of p.words) L.words.set(x.id, x);
    for (const x of p.grammar) L.grammar.set(x.id, x);
    for (const x of p.sentences) L.sentences.set(x.id, x);
    for (const x of p.japanNotes) L.notes.set(x.id, x);
    for (const x of p.lessons) L.lessons.set(x.id, x);
    for (const x of p.exercises) {
      L.exercises.set(x.id, x);
      for (const id of x.itemIds) L.exercisesByItem.set(id, [...(L.exercisesByItem.get(id) ?? []), x]);
    }
  }
  return L;
}

export type AnswerLang = 'ja' | 'en' | 'romaji';

export interface Shown {
  /** Instruction line, e.g. "Meaning?" */
  ask: string;
  /** Large Japanese (or English) text to recall from. */
  big?: string;
  /** Furigana in bracket form, when the big text is a sentence. */
  furigana?: string;
  /** A character to highlight inside `big` (the kanji being tested in a word). */
  highlight?: string;
  /** Smaller line under the big text (an English sentence, a hint). */
  sub?: string;
  audioRef?: string;
}

export type Prompt =
  | { mode: 'type'; lang: AnswerLang; shown: Shown; accepted: string[]; explanation: string | null }
  | { mode: 'choice'; shown: Shown; choices: string[]; answer: string; explanation: string | null };

export interface CardRef {
  id: string;
  itemId: string;
  cardType: string;
  reps: number;
}

/** Rotate through alternatives each time a card comes back. */
const rotate = <T>(list: readonly T[], reps: number): T | undefined => (list.length ? list[reps % list.length] : undefined);

/** Deterministic shuffle so a choice question looks the same if it is redrawn. */
export function shuffled<T>(list: readonly T[], seed: string): T[] {
  return [...list]
    .map((x, i) => ({ x, k: hashUnit(`${seed}#${i}`) }))
    .sort((a, b) => a.k - b.k)
    .map((p) => p.x);
}

const isJapanese = (s: string): boolean => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(s);

/** Plain text of a bracket-furigana string: 日本[にほん] → 日本 */
export const furiganaText = (f: string): string => f.replace(/\[[^\]]*\]/gu, '');
/** Kana reading of a bracket-furigana string: 日本[にほん]に → にほんに */
export function furiganaReading(f: string): string {
  return f.replace(/([^\s[\]]+)\[([^\]]*)\]/gu, (_m, base: string, reading: string) => {
    // Keep any kana before the kanji run in the base: お茶[ちゃ] → おちゃ
    const lead = base.match(/^[\p{Script=Hiragana}\p{Script=Katakana}]*/u)?.[0] ?? '';
    return lead + reading;
  });
}

function exerciseFor(L: ItemLookup, itemId: string, types: Exercise['type'][], reps: number): Exercise | undefined {
  return rotate((L.exercisesByItem.get(itemId) ?? []).filter((e) => types.includes(e.type)), reps);
}

function exercisePrompt(e: Exercise, seed: string, ask: string): Prompt {
  if (e.distractors.length > 0) {
    return {
      mode: 'choice',
      shown: { ask, big: e.prompt, ...(e.audioRef ? { audioRef: e.audioRef } : {}) },
      choices: shuffled([e.answers[0]!, ...e.distractors], seed),
      answer: e.answers[0]!,
      explanation: e.explanation || null,
    };
  }
  return {
    mode: 'type',
    lang: e.answers.some(isJapanese) ? 'ja' : 'en',
    shown: { ask, big: e.prompt, ...(e.audioRef ? { audioRef: e.audioRef } : {}) },
    accepted: e.answers,
    explanation: e.explanation || null,
  };
}

/** The prompt for one card, or null if its item is no longer in the content. */
export function promptFor(card: CardRef, L: ItemLookup): Prompt | null {
  const kind = itemKind(card.itemId);
  const seed = `${card.id}@${card.reps}`;
  switch (kind) {
    case 'kana': {
      const k = L.kana.get(card.itemId);
      if (!k) return null;
      if (card.cardType === 'char-to-sound') {
        return { mode: 'type', lang: 'romaji', shown: { ask: 'How is this read? (type romaji)', big: k.char }, accepted: [k.romaji], explanation: null };
      }
      return {
        mode: 'type', lang: 'ja',
        shown: { ask: `Type the ${k.type} you hear`, audioRef: k.audioRef, ...(k.type === 'katakana' ? { sub: 'Katakana answers may be typed in hiragana.' } : {}) },
        accepted: [k.char], explanation: null,
      };
    }
    case 'kanji': {
      const k = L.kanji.get(card.itemId);
      if (!k) return null;
      if (card.cardType === 'meaning') {
        return { mode: 'type', lang: 'en', shown: { ask: 'Meaning of this kanji?', big: k.char }, accepted: k.meanings, explanation: null };
      }
      if (card.cardType === 'reading-in-word') {
        const words = k.exampleWordIds.map((id) => L.words.get(id)).filter((w): w is Word => !!w && !!w.kanjiForm?.includes(k.char));
        const w = rotate(words, card.reps);
        if (!w) return null;
        return {
          mode: 'type', lang: 'ja',
          shown: { ask: 'Read this word (type kana)', big: w.kanjiForm!, highlight: k.char, sub: w.meanings[0] },
          accepted: [w.kana], explanation: null,
        };
      }
      return { mode: 'type', lang: 'ja', shown: { ask: `Write the kanji for “${k.meanings[0]}”`, sub: 'Handwriting arrives with stroke tracing in Milestone 4.' }, accepted: [k.char], explanation: null };
    }
    case 'word': {
      const w = L.words.get(card.itemId);
      if (!w) return null;
      const written = w.kanjiForm ?? w.kana;
      if (card.cardType === 'ja-en') {
        return { mode: 'type', lang: 'en', shown: { ask: 'Meaning?', big: written }, accepted: w.meanings, explanation: null };
      }
      if (card.cardType === 'en-ja') {
        return {
          mode: 'type', lang: 'ja',
          shown: { ask: 'Say it in Japanese (type kana or use your IME)', big: w.meanings.slice(0, 3).join('; ') },
          accepted: [w.kana, ...(w.kanjiForm ? [w.kanjiForm] : [])], explanation: null,
        };
      }
      return { mode: 'type', lang: 'en', shown: { ask: 'What does this word mean?', audioRef: w.audioRef }, accepted: w.meanings, explanation: null };
    }
    case 'grammar': {
      const g = L.grammar.get(card.itemId);
      if (!g) return null;
      if (card.cardType === 'cloze') {
        const e = exerciseFor(L, g.id, ['cloze'], card.reps);
        if (e) return exercisePrompt(e, seed, 'Fill the gap');
        return { mode: 'type', lang: 'ja', shown: { ask: 'Which pattern means this? (type it)', big: g.meaning }, accepted: [g.pattern, g.pattern.replace(/^[〜~]/u, '')], explanation: g.notes || null };
      }
      if (card.cardType === 'build') {
        const e = exerciseFor(L, g.id, ['sentence-building', 'translation'], card.reps);
        if (e) return exercisePrompt(e, seed, 'Build the sentence in Japanese');
        const s = rotate(g.sentenceIds.map((id) => L.sentences.get(id)).filter((x): x is Sentence => !!x), card.reps);
        if (!s) return null;
        return {
          mode: 'type', lang: 'ja',
          shown: { ask: `Say this in Japanese using ${g.pattern}`, big: s.en, sub: `Politeness: ${s.politeness}` },
          accepted: [s.ja, furiganaReading(s.furigana)], explanation: g.notes || null,
        };
      }
      const e = exerciseFor(L, g.id, ['pattern-choice'], card.reps);
      if (e) return exercisePrompt(e, seed, 'Pick the right pattern');
      const others = g.contrastWithIds.map((id) => L.grammar.get(id)?.pattern).filter((p): p is string => !!p);
      const pool = others.length >= 2 ? others : [...L.grammar.values()].filter((x) => x.id !== g.id).map((x) => x.pattern);
      const distractors = shuffled([...new Set(pool)].filter((p) => p !== g.pattern), seed).slice(0, 3);
      if (distractors.length === 0) {
        return { mode: 'type', lang: 'ja', shown: { ask: 'Which pattern means this? (type it)', big: g.meaning }, accepted: [g.pattern, g.pattern.replace(/^[〜~]/u, '')], explanation: g.notes || null };
      }
      return { mode: 'choice', shown: { ask: 'Which pattern fits this meaning?', big: g.meaning }, choices: shuffled([g.pattern, ...distractors], seed), answer: g.pattern, explanation: g.notes || null };
    }
    case 'note': {
      const n = L.notes.get(card.itemId);
      const q = n?.reviewQuestions[Number(card.cardType.slice(1))];
      if (!n || !q) return null;
      const accepted = [q.a, ...q.accept];
      return { mode: 'type', lang: accepted.some(isJapanese) ? 'ja' : 'en', shown: { ask: n.title, big: q.q }, accepted, explanation: null };
    }
    default:
      return null;
  }
}

/** Check an answer against a prompt. `allowNearMiss` is false on the "typo?" retry. */
export function checkAnswer(p: Prompt, input: string, opts: { allowNearMiss?: boolean } = {}): Check {
  if (p.mode === 'choice') {
    const ok = input === p.answer;
    return { verdict: ok ? 'correct' : 'wrong', expected: p.answer, reason: ok ? null : `The answer is ${p.answer}.`, rule: p.explanation };
  }
  if (p.lang === 'romaji') {
    const want = katakanaToHiragana(romajiToKana(p.accepted[0]!));
    const got = katakanaToHiragana(romajiToKana(input.trim()));
    const ok = got === want;
    return {
      verdict: ok ? 'correct' : 'wrong',
      expected: p.accepted[0]!,
      reason: ok ? null : `This is read “${p.accepted[0]}”${input.trim() ? `, not “${input.trim()}”` : ''}.`,
      rule: null,
    };
  }
  if (p.lang === 'ja') {
    const c = checkJapanese(romajiToKana(input), p.accepted, opts);
    return c.verdict === 'wrong' && p.explanation ? { ...c, rule: c.rule ?? p.explanation } : c;
  }
  // English answers that are themselves Japanese-free free text.
  const c = checkEnglish(input, p.accepted);
  return c.verdict === 'wrong' && p.explanation ? { ...c, rule: p.explanation } : c;
}

export interface ItemSummary {
  id: string;
  kind: ReturnType<typeof itemKind>;
  title: string;
  reading: string | null;
  meanings: string[];
  pitch: { kana: string; drop: number } | null;
  politeness: string[];
  marks: string[];
  sentences: Sentence[];
  mnemonic: string | null;
  notes: string | null;
  /** Audio of the item itself (kana sound, word). */
  audioRef: string | null;
}

/** What the feedback panel, the lesson screen and the tough items deck show about an item. */
export function describeItem(itemId: string, L: ItemLookup): ItemSummary | null {
  const kind = itemKind(itemId);
  const sentences = (ids: readonly string[]) => ids.map((id) => L.sentences.get(id)).filter((s): s is Sentence => !!s);
  const base = { id: itemId, kind, reading: null, pitch: null, politeness: [], marks: [], sentences: [], mnemonic: null, notes: null, audioRef: null };
  if (kind === 'kana') {
    const k = L.kana.get(itemId);
    return k ? { ...base, title: k.char, reading: k.romaji, meanings: [`${k.type}: ${k.romaji}`], audioRef: k.audioRef } : null;
  }
  if (kind === 'kanji') {
    const k = L.kanji.get(itemId);
    if (!k) return null;
    const words = k.exampleWordIds.map((id) => L.words.get(id)).filter((w): w is Word => !!w);
    return {
      ...base, title: k.char,
      reading: [...k.onyomi, ...k.kunyomi].join('、') || null,
      meanings: k.meanings,
      sentences: sentences(words.flatMap((w) => w.sentenceIds)).slice(0, 4),
      mnemonic: k.mnemonic ?? null,
      notes: words.length ? `In words: ${words.map((w) => `${w.kanjiForm ?? w.kana} (${w.kana}, ${w.meanings[0]})`).join(', ')}` : null,
    };
  }
  if (kind === 'word') {
    const w = L.words.get(itemId);
    if (!w) return null;
    const ss = sentences(w.sentenceIds);
    return {
      ...base, title: w.kanjiForm ?? w.kana, reading: w.kana, meanings: w.meanings,
      pitch: { kana: w.kana, drop: w.pitchPattern.drop },
      politeness: [...new Set(ss.map((s) => s.politeness))], marks: w.marks, sentences: ss, mnemonic: w.mnemonic ?? null, audioRef: w.audioRef,
    };
  }
  if (kind === 'grammar') {
    const g = L.grammar.get(itemId);
    if (!g) return null;
    return {
      ...base, title: g.pattern, meanings: [g.meaning], politeness: g.politeness, marks: g.marks,
      sentences: sentences(g.sentenceIds), mnemonic: g.mnemonic ?? null,
      notes: [g.formation, g.notes].filter(Boolean).join('\n\n') || null,
    };
  }
  if (kind === 'note') {
    const n = L.notes.get(itemId);
    return n ? { ...base, title: n.title, meanings: n.reviewQuestions.map((q) => `${q.q} — ${q.a}`) } : null;
  }
  return null;
}

/**
 * Fresh examples for a tough item: sentences from anywhere in the content that use the word
 * (or the kanji), excluding the ones it was taught with.
 */
export function freshExamples(itemId: string, L: ItemLookup, limit = 3): Sentence[] {
  const kind = itemKind(itemId);
  let needles: string[] = [];
  let taught = new Set<string>();
  if (kind === 'word') {
    const w = L.words.get(itemId);
    if (w) {
      needles = [w.kanjiForm ?? w.kana];
      taught = new Set(w.sentenceIds);
    }
  } else if (kind === 'kanji') {
    const k = L.kanji.get(itemId);
    if (k) needles = [k.char];
  } else if (kind === 'grammar') {
    const g = L.grammar.get(itemId);
    if (g) taught = new Set(g.sentenceIds);
  }
  if (needles.length === 0) return [];
  return [...L.sentences.values()].filter((s) => !taught.has(s.id) && needles.some((n) => s.ja.includes(n))).slice(0, limit);
}
