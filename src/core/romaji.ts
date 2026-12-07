/**
 * Romaji-to-kana converter (Learning rule 4: reading answers are typed in kana, through the
 * system IME or this converter). Accepts Hepburn and wāpuro spellings: shi/si, chi/ti,
 * tsu/tu, fu/hu, ji/zi, sha/sya, nn or n' for ん, double consonants for っ, "-" for ー.
 *
 * Converts as you type: letters that could still become a kana (a lone "k", a final "n")
 * stay as they are until the next letter decides them.
 */

const BASE: Record<string, string> = {
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  sa: 'さ', si: 'し', shi: 'し', su: 'す', se: 'せ', so: 'そ',
  ta: 'た', ti: 'ち', chi: 'ち', tu: 'つ', tsu: 'つ', te: 'て', to: 'と',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', wi: 'うぃ', we: 'うぇ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  ye: 'いぇ',
  she: 'しぇ', che: 'ちぇ', je: 'じぇ',
  tsa: 'つぁ', tsi: 'つぃ', tse: 'つぇ', tso: 'つぉ',
  thi: 'てぃ', dhi: 'でぃ', thu: 'てゅ', dhu: 'でゅ',
  twu: 'とぅ', dwu: 'どぅ',
  kwa: 'くぁ', gwa: 'ぐぁ',
  // small kana
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  xtu: 'っ', ltu: 'っ', xtsu: 'っ', ltsu: 'っ', xwa: 'ゎ', lwa: 'ゎ',
  xka: 'ゕ', xke: 'ゖ',
};

/** y-combinations: kya, sha/sya, cha/cya/tya, ja/jya/zya, ... */
const Y_ROWS: Record<string, string> = {
  ky: 'き', gy: 'ぎ', sy: 'し', sh: 'し', zy: 'じ', jy: 'じ', j: 'じ', ty: 'ち', cy: 'ち', ch: 'ち',
  dy: 'ぢ', ny: 'に', hy: 'ひ', by: 'び', py: 'ぴ', my: 'み', ry: 'り', fy: 'ふ', vy: 'ゔ',
};
const SMALL_Y: Record<string, string> = { a: 'ゃ', u: 'ゅ', o: 'ょ' };

const TABLE: Record<string, string> = { ...BASE };
for (const [lead, kana] of Object.entries(Y_ROWS)) {
  for (const [v, small] of Object.entries(SMALL_Y)) {
    const key = lead + v;
    if (!(key in BASE)) TABLE[key] = kana + small;
  }
}

const PUNCT: Record<string, string> = {
  '-': 'ー', ',': '、', '.': '。', '?': '？', '!': '！', '[': '「', ']': '」', '~': '〜',
};

const PREFIXES = new Set<string>();
for (const key of Object.keys(TABLE)) for (let i = 1; i < key.length; i++) PREFIXES.add(key.slice(0, i));
const MAX_KEY = Math.max(...Object.keys(TABLE).map((k) => k.length));

const isConsonant = (c: string | undefined): boolean => c !== undefined && /^[bcdfghjklmpqrstvwxyz]$/u.test(c);

export interface Conversion {
  /** Converted text. */
  kana: string;
  /** Letters at the end that may still become kana (e.g. "k", "sh", a final "n"). */
  pending: string;
}

/**
 * Convert romaji to hiragana (or katakana). Characters that are already kana or kanji pass
 * through unchanged, so mixed input like "お茶wo" works.
 */
export function convertRomaji(input: string, opts: { katakana?: boolean; final?: boolean } = {}): Conversion {
  const src = input.normalize('NFKC').toLowerCase();
  let out = '';
  let i = 0;
  let pending = '';
  while (i < src.length) {
    const c = src[i]!;
    if (!/[a-z']/u.test(c)) {
      out += PUNCT[c] ?? c;
      i += 1;
      continue;
    }
    // n: nn or n' is ん; n before a consonant (not y) is ん; final n waits.
    if (c === 'n') {
      const next = src[i + 1];
      if (next === 'n') {
        // Hepburn spelling: "konnichiha" is こんにちは, so before a vowel or y the second n
        // starts the next kana. Otherwise "nn" is ん (type n' for ん + vowel: tan'i).
        const after = src[i + 2];
        out += 'ん';
        i += after !== undefined && /[aiueoy]/u.test(after) ? 1 : 2;
        continue;
      }
      if (next === "'") {
        out += 'ん';
        i += 2;
        continue;
      }
      if (next === undefined) {
        if (opts.final) out += 'ん';
        else pending = 'n';
        i += 1;
        continue;
      }
      if (isConsonant(next) && next !== 'y') {
        out += 'ん';
        i += 1;
        continue;
      }
      if (!/[a-z]/u.test(next)) {
        out += 'ん';
        i += 1;
        continue;
      }
    }
    // Doubled consonant (kk, tt, ss, ...) and "tch" give small っ.
    const next = src[i + 1];
    if (isConsonant(c) && c !== 'n' && (next === c || (c === 't' && next === 'c' && src[i + 2] === 'h'))) {
      out += 'っ';
      i += 1;
      continue;
    }
    // Longest table match.
    let matched = false;
    for (let len = Math.min(MAX_KEY, src.length - i); len >= 1; len--) {
      const chunk = src.slice(i, i + len);
      const kana = TABLE[chunk];
      if (kana) {
        out += kana;
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const rest = src.slice(i);
    if (PREFIXES.has(rest)) {
      // Could still become a kana once more letters arrive.
      pending = rest;
      break;
    }
    if (c === "'") {
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  if (opts.final && pending && pending !== 'n') {
    out += pending;
    pending = '';
  }
  if (opts.final) pending = '';
  const kana = opts.katakana ? hiraganaToKatakana(out) : out;
  return { kana, pending };
}

/** Final conversion for checking an answer: everything converted, leftovers kept as typed. */
export const romajiToKana = (input: string, katakana = false): string => convertRomaji(input, { final: true, katakana }).kana;

export function hiraganaToKatakana(text: string): string {
  return text.replace(/[ぁ-ゖ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}
