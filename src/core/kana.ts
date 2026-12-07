/**
 * Kana utilities shared by content validation and answer checking.
 * Pure TypeScript: no React or Tauri imports.
 */

const SMALL_KANA_NO_MORA = new Set([
  'ゃ', 'ゅ', 'ょ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'ゎ',
  'ャ', 'ュ', 'ョ', 'ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ヮ',
]);

/** True if every character is hiragana, katakana, the long-vowel mark or a middle dot. */
export function isKana(text: string): boolean {
  return text.length > 0 && /^[ぁ-ゖゝゞァ-ヺーヽヾ・]+$/u.test(text);
}

/**
 * Count morae in a kana string. Small ya/yu/yo and small vowels join the previous mora;
 * small tsu (っ), ん and the long-vowel mark (ー) each count as one mora.
 */
export function countMorae(kana: string): number {
  let count = 0;
  for (const ch of kana) {
    if (ch === '・' || ch === ' ') continue;
    if (SMALL_KANA_NO_MORA.has(ch)) continue;
    count += 1;
  }
  return count;
}

/** Split kana into morae (useful for drawing the pitch line over each mora). */
export function splitMorae(kana: string): string[] {
  const out: string[] = [];
  for (const ch of kana) {
    if (ch === '・' || ch === ' ') continue;
    if (SMALL_KANA_NO_MORA.has(ch) && out.length > 0) {
      out[out.length - 1] += ch;
    } else {
      out.push(ch);
    }
  }
  return out;
}

/** Convert katakana to hiragana (leaves everything else untouched). */
export function katakanaToHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export type PitchType = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';

/**
 * Pitch accent type from the downstep position (the mora after which pitch drops;
 * 0 means no drop) and the word's mora count.
 */
export function pitchTypeFor(drop: number, morae: number): PitchType {
  if (drop === 0) return 'heiban';
  if (drop === 1) return 'atamadaka';
  if (drop === morae) return 'odaka';
  return 'nakadaka';
}

/** High/low pattern per mora (true = high), plus the following particle as the last entry. */
export function pitchHighLow(drop: number, morae: number): boolean[] {
  const pattern: boolean[] = [];
  for (let i = 1; i <= morae + 1; i++) {
    if (drop === 1) {
      pattern.push(i === 1);
    } else if (i === 1) {
      pattern.push(false);
    } else if (drop === 0) {
      pattern.push(true);
    } else {
      pattern.push(i <= drop);
    }
  }
  return pattern;
}
