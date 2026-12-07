/**
 * Curriculum order: which rung introduces each kanji and word. Placement banks and content
 * generation both use this, so placement tests exactly what each rung will teach.
 *
 * Kanji: old JLPT level first (4 = easiest; these line up with the ladder's cumulative
 * targets: 103 + 181 ≈ Rung 5's 300, + 739 ≈ Rung 9's 1,000), then newspaper frequency,
 * then stroke count; split at the ladder's kanji targets.
 *
 * Words: the better of two frequency ranks (JMdict newspaper bands and Kanjium's novel
 * counts, so everyday words are not buried under news vocabulary), but never earlier than
 * the rung that introduces all of the word's kanji; split at the ladder's word targets.
 */

export interface OrderKanji {
  char: string;
  jlptOld: number | null;
  freq: number | null;
  strokeCount: number;
}

export interface OrderWord {
  /** Written form used for kanji and frequency lookup (first kanji form, else first reading). */
  written: string;
  /** Rank by newspaper frequency among the imported words (0 = most frequent). */
  newsRank: number;
  /** Count in the novels corpus, if present. */
  novelCount: number | null;
}

/** Rung for an index in a sequence split at cumulative targets (`targets[i]` = end of rung i+1). */
export function rungForIndex(index: number, cumulativeTargets: readonly number[]): number {
  for (let i = 0; i < cumulativeTargets.length; i++) if (index < cumulativeTargets[i]!) return i + 1;
  return cumulativeTargets.length;
}

export function orderKanji<T extends OrderKanji>(kanji: readonly T[], targets: readonly number[]): (T & { rung: number })[] {
  const sorted = [...kanji].sort(
    (a, b) => (b.jlptOld ?? 0) - (a.jlptOld ?? 0) || (a.freq ?? 9999) - (b.freq ?? 9999) || a.strokeCount - b.strokeCount,
  );
  return sorted.map((k, i) => ({ ...k, rung: Math.max(2, rungForIndex(i, targets)) }));
}

const isHan = (c: string) => /\p{Script=Han}/u.test(c);

/**
 * @param kanjiRung rung of each jōyō kanji; any other kanji counts as Rung 12.
 * @returns words sorted in curriculum order with their rung.
 */
export function orderWords<T extends OrderWord>(words: readonly T[], kanjiRung: ReadonlyMap<string, number>, targets: readonly number[]): (T & { rung: number })[] {
  const byNovel = words
    .map((w, i) => ({ i, c: w.novelCount ?? 0 }))
    .filter((x) => x.c > 0)
    .sort((a, b) => b.c - a.c);
  const novelRank = new Map<number, number>();
  byNovel.forEach((x, rank) => novelRank.set(x.i, rank));

  const scored = words.map((w, i) => {
    const freqRank = Math.min(w.newsRank, novelRank.get(i) ?? Infinity);
    const needs = Math.max(1, ...[...w.written].filter(isHan).map((c) => kanjiRung.get(c) ?? 12));
    // Earliest index allowed: the start of the rung that has taught all its kanji.
    const floor = needs <= 1 ? 0 : targets[needs - 2]!;
    return { w, score: Math.max(freqRank, floor), freqRank, needs };
  });
  scored.sort((a, b) => a.score - b.score || a.freqRank - b.freqRank);
  // A band that runs short of kanji-free words still never teaches a word before its kanji.
  return scored.map((s, i) => ({ ...s.w, rung: Math.max(rungForIndex(i, targets), s.needs) }));
}
