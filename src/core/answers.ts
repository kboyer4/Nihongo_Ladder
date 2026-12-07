/**
 * Answer checking (Session builder rule 5; Learning rule 5).
 * - Japanese answers: kana and kanji forms are equivalent (おちゃ is accepted for お茶),
 *   katakana and hiragana are compared alike, and one wrong kana is a near miss that gets a
 *   single "typo?" retry.
 * - English answers: matched against the item's meanings, forgiving small typos.
 * - Every wrong answer carries the reason and the rule, never just "wrong".
 */
import { tuning } from '../config/tuning';
import { katakanaToHiragana } from './kana';

export type Verdict = 'correct' | 'near-miss' | 'wrong';

export interface Check {
  verdict: Verdict;
  /** The accepted form closest to what was typed. */
  expected: string;
  /** Why it was wrong (or which rule a near miss broke), in plain English. */
  reason: string | null;
  /** The rule behind the mistake, when a common pattern is recognised. */
  rule: string | null;
}

const JA_IGNORED = /[\s、。・,.!?！？「」『』（）()〜~]/gu;

/** NFKC, katakana folded to hiragana, spaces and punctuation removed. */
export function normaliseJa(text: string): string {
  return katakanaToHiragana(text.normalize('NFKC').replace(JA_IGNORED, '')).toLowerCase();
}

const isKanaOnly = (s: string): boolean => /^[ぁ-ゖー]+$/u.test(s);

/** Levenshtein distance by code point. */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length]!;
}

/**
 * Check a Japanese answer against every accepted form (reading, kanji form, variants).
 * `allowNearMiss` is false on the retry after a "typo?" so a second slip counts as wrong.
 */
export function checkJapanese(input: string, accepted: readonly string[], opts: { allowNearMiss?: boolean } = {}): Check {
  const allowNearMiss = opts.allowNearMiss ?? true;
  const typed = normaliseJa(input);
  const forms = accepted.map((a) => ({ raw: a, norm: normaliseJa(a) })).filter((f) => f.norm.length > 0);
  const first = forms[0]?.raw ?? '';
  if (!typed) return { verdict: 'wrong', expected: first, reason: 'No answer was given.', rule: null };
  const exact = forms.find((f) => f.norm === typed);
  if (exact) return { verdict: 'correct', expected: exact.raw, reason: null, rule: null };

  // Closest kana form, for near misses and mistake explanations.
  const kanaForms = forms.filter((f) => isKanaOnly(f.norm));
  let best = kanaForms[0];
  let bestDist = best ? editDistance(typed, best.norm) : Infinity;
  for (const f of kanaForms.slice(1)) {
    const d = editDistance(typed, f.norm);
    if (d < bestDist) {
      best = f;
      bestDist = d;
    }
  }
  const expected = best?.raw ?? first;
  const explained = best ? explainKanaMistake(typed, best.norm) : null;
  if (
    allowNearMiss &&
    best &&
    isKanaOnly(typed) &&
    [...best.norm].length >= 2 &&
    bestDist <= tuning.answers.nearMissMaxWrongKana
  ) {
    return {
      verdict: 'near-miss',
      expected,
      reason: 'One kana is off. Typo? Try once more.',
      rule: explained?.rule ?? null,
    };
  }
  return {
    verdict: 'wrong',
    expected,
    reason: explained?.reason ?? `You typed ${input.trim()}; the answer is ${accepted.join(' / ')}.`,
    rule: explained?.rule ?? null,
  };
}

// --- Mistake patterns ----------------------------------------------------------

const DAKUTEN_BASE: Record<string, string> = {};
{
  const voiced = 'がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゔ';
  const plain = 'かきくけこさしすせそたちつてとはひふへほはひふへほう';
  [...voiced].forEach((v, i) => (DAKUTEN_BASE[v] = plain[i]!));
}
const stripDakuten = (s: string): string => [...s].map((c) => DAKUTEN_BASE[c] ?? c).join('');

const SMALL_TO_BIG: Record<string, string> = { ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お' };
const enlargeSmall = (s: string): string => [...s].map((c) => SMALL_TO_BIG[c] ?? c).join('');

const VOWEL_OF: Record<string, string> = {};
{
  const rows = ['あかさたなはまやらわがざだばぱゃ', 'いきしちにひみりぎじぢびぴぃ', 'うくすつぬふむゆるぐずづぶぷゅぅ', 'えけせてねへめれげぜでべぺぇ', 'おこそとのほもよろをごぞどぼぽょぉ'];
  const vowels = 'あいうえお';
  rows.forEach((row, i) => [...row].forEach((c) => (VOWEL_OF[c] = vowels[i]!)));
}
/** Remove vowel lengthening: おかあさん → おかさん, とうきょう → ときょ, ー dropped. */
function shortenVowels(s: string): string {
  const chars = [...s];
  const out: string[] = [];
  for (const c of chars) {
    const prev = out[out.length - 1];
    if (c === 'ー') continue;
    if (prev !== undefined) {
      const v = VOWEL_OF[prev];
      if (v && (c === v || (v === 'お' && c === 'う') || (v === 'え' && c === 'い'))) continue;
    }
    out.push(c);
  }
  return out.join('');
}

const PAIRS: [string, string][] = [
  ['じ', 'ぢ'],
  ['ず', 'づ'],
  ['わ', 'は'],
  ['お', 'を'],
  ['え', 'へ'],
];

/** Recognise the common kana slips and name the rule behind them. */
export function explainKanaMistake(typed: string, expected: string): { reason: string; rule: string } | null {
  if (typed === expected) return null;
  if (typed.replace(/っ/gu, '') === expected.replace(/っ/gu, '')) {
    const missing = expected.includes('っ') && countOf(typed, 'っ') < countOf(expected, 'っ');
    return {
      reason: missing ? `${expected} has a small っ that is missing.` : `${expected} has no small っ there.`,
      rule: 'Small っ is a one-beat pause before the next consonant (きって kitte, two t sounds). Leaving it out or adding it changes the word.',
    };
  }
  if (shortenVowels(typed) === shortenVowels(expected)) {
    return {
      reason: `The vowel length differs: the answer is ${expected}.`,
      rule: 'Long vowels last two beats and change meaning (おばさん aunt, おばあさん grandmother). Long お is usually written おう, long え usually えい; katakana uses ー.',
    };
  }
  if (enlargeSmall(typed) === enlargeSmall(expected)) {
    return {
      reason: `Check the small ゃ/ゅ/ょ: the answer is ${expected}.`,
      rule: 'A small ゃ, ゅ or ょ joins the kana before it into one beat (きょ kyo is one beat; きよ kiyo is two).',
    };
  }
  if (stripDakuten(typed) === stripDakuten(expected)) {
    return {
      reason: `Check the voicing marks (゛ ゜): the answer is ${expected}.`,
      rule: 'The two dots ゛ voice a sound (か ka → が ga) and the circle ゜ turns h into p (は ha → ぱ pa).',
    };
  }
  for (const [a, b] of PAIRS) {
    if (typed.replaceAll(a, b) === expected.replaceAll(a, b)) {
      return {
        reason: `${a} and ${b} sound alike here; this word is written ${expected}.`,
        rule:
          a === 'じ' || a === 'ず'
            ? 'ぢ and づ are rare: they appear mainly when a word built on ち or つ is voiced (はなぢ nosebleed from はな + ち, つづく).'
            : 'The particles は, を and へ are read wa, o and e but keep their old spelling; inside ordinary words, write the sound (わ, お, え).',
      };
    }
  }
  return null;
}

const countOf = (s: string, ch: string): number => [...s].filter((c) => c === ch).length;

// --- English -------------------------------------------------------------------

/** Lower case, parenthetical notes and leading "to"/articles removed, punctuation dropped. */
export function normaliseEn(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\([^)]*\)/gu, ' ')
    .replace(/[^\p{L}\p{N}' ]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^(to|a|an|the) /u, '')
    .trim();
}

/** Every accepted English form: each meaning, and each part of meanings joined with ";". */
export function englishForms(meanings: readonly string[]): string[] {
  const out = new Set<string>();
  for (const m of meanings) {
    for (const part of m.split(/[;/]/u)) {
      const n = normaliseEn(part);
      if (n) out.add(n);
    }
  }
  return [...out];
}

function typoAllowance(length: number): number {
  if (length >= 10) return tuning.answers.englishTyposAt10;
  if (length >= 5) return tuning.answers.englishTyposAt5;
  return 0;
}

export function checkEnglish(input: string, meanings: readonly string[]): Check {
  const typed = normaliseEn(input);
  const forms = englishForms(meanings);
  const shown = meanings.join('; ');
  if (!typed) return { verdict: 'wrong', expected: shown, reason: 'No answer was given.', rule: null };
  for (const f of forms) {
    if (f === typed) return { verdict: 'correct', expected: f, reason: null, rule: null };
  }
  for (const f of forms) {
    if (editDistance(f, typed) <= typoAllowance(f.length)) {
      return { verdict: 'correct', expected: f, reason: `Accepted; spelled "${f}".`, rule: null };
    }
  }
  return {
    verdict: 'wrong',
    expected: shown,
    reason: `"${input.trim()}" is not one of the meanings: ${shown}. If your answer means the same, mark it right.`,
    rule: null,
  };
}
