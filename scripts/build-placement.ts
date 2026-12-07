/**
 * Generate the kanji and vocabulary placement banks from content/dict/.
 *
 *   npx tsx scripts/build-placement.ts
 *
 * Each kanji and word carries the rung that introduces it (scripts/lib/curriculum-order.ts,
 * applied by import-dict). Content generation uses the same rungs, so placement tests the
 * material each rung will teach. Output is deterministic (seeded).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LADDER } from '../src/config/ladder';
import { PlacementBank, type PlacementItem } from '../src/content/schema';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PER_RUNG = 16;

interface DictKanji { char: string; rung: number; meanings: string[]; onyomi: string[]; kunyomi: string[] }
interface DictWord { id: number; rung: number; k: string[]; r: string[]; nf: number | null; senses: { pos: string[]; gloss: string[]; misc?: string[] }[] }

const kanji = (JSON.parse(readFileSync(join(root, 'content/dict/kanji.json'), 'utf8')) as { kanji: DictKanji[] }).kanji;
const words = (JSON.parse(readFileSync(join(root, 'content/dict/words.json'), 'utf8')) as { words: DictWord[] }).words;

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261207);
const pick = <T>(xs: readonly T[], n: number): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a.slice(0, n);
};

const rungs = LADDER.map((r) => r.id);

const cleanGloss = (g: string) => g.replace(/\s*\([^)]*\)/gu, '').trim();
const distinct = (xs: string[]) => [...new Set(xs)];

// --- Kanji -------------------------------------------------------------------
const kanjiItems: PlacementItem[] = [];
for (const rung of rungs) {
  const band = kanji.filter((k) => k.rung === rung && k.meanings.length > 0);
  if (band.length < 4) continue;
  const known = new Set(kanji.filter((k) => k.rung <= rung).map((k) => k.char));
  const chosen = pick(band, PER_RUNG);
  chosen.forEach((k, i) => {
    const kind = i % 2 === 0 ? 'meaning' : 'reading';
    if (kind === 'reading') {
      // A common word using this kanji whose other kanji are all at or below this rung.
      const word = words.find(
        (w) => w.k[0] && w.k[0].includes(k.char) && w.k[0].length >= 2 && [...w.k[0]].every((c) => !/\p{Script=Han}/u.test(c) || known.has(c)),
      );
      if (word) {
        const others = distinct(
          words
            .filter((w) => w !== word && w.r[0] && w.r[0].length === word.r[0]!.length && w.r[0] !== word.r[0] && w.k[0])
            .slice(0, 4000)
            .map((w) => w.r[0]!),
        );
        const distractors = pick(others, 3);
        kanjiItems.push({
          id: `place-kanji-r${rung}-${i + 1}`,
          rung,
          prompt: 'How is this word read?',
          ja: word.k[0]!,
          choices: [word.r[0]!, ...distractors],
          answer: 0,
          explanation: `${word.k[0]} is read ${word.r[0]} (${cleanGloss(word.senses[0]?.gloss[0] ?? '')}).`,
        });
        return;
      }
    }
    const meaning = k.meanings[0]!;
    const others = pick(band.filter((o) => o !== k && o.meanings[0] !== meaning), 3).map((o) => o.meanings[0]!);
    kanjiItems.push({
      id: `place-kanji-r${rung}-${i + 1}`,
      rung,
      prompt: 'What does this kanji mean?',
      ja: k.char,
      choices: [meaning, ...others],
      answer: 0,
      explanation: `${k.char}: ${k.meanings.slice(0, 3).join(', ')}.`,
    });
  });
}

// --- Vocabulary --------------------------------------------------------------
// Written forms shared by several entries (市場 いちば/しじょう) are ambiguous as questions.
const formCount = new Map<string, number>();
for (const w of words) for (const f of [w.k[0] ?? w.r[0]!]) formCount.set(f, (formCount.get(f) ?? 0) + 1);
const usable = words.filter((w) => {
  if ((formCount.get(w.k[0] ?? w.r[0]!) ?? 0) > 1) return false;
  if (/[0-9０-９]/u.test(w.k[0] ?? w.r[0]!)) return false;
  const s = w.senses[0];
  if (!s || !w.r[0]) return false;
  if (s.misc?.some((m) => ['abbr', 'arch', 'obs', 'vulg', 'derog'].includes(m))) return false;
  if (s.pos.some((p) => p.startsWith('n-pr') || p === 'exp' || p === 'cop' || p === 'int' || p === 'prt' || p === 'aux' || p === 'conj' || p.startsWith('aux'))) return false;
  const g = cleanGloss(s.gloss[0] ?? '');
  return g.length > 0 && g.length <= 30;
});
const vocabItems: PlacementItem[] = [];
for (const rung of rungs) {
  const band = usable.filter((w) => w.rung === rung);
  if (band.length < 4) continue;
  const chosen = pick(band, PER_RUNG);
  chosen.forEach((w, i) => {
    const written = w.k[0] ?? w.r[0]!;
    const meaning = cleanGloss(w.senses[0]!.gloss[0]!);
    const pool = band.filter((o) => o !== w && cleanGloss(o.senses[0]!.gloss[0]!) !== meaning);
    const samePos = pool.filter((o) => o.senses[0]!.pos[0] === w.senses[0]!.pos[0]);
    const others = pick(samePos.length >= 3 ? samePos : pool, 3);
    if (i % 2 === 0) {
      vocabItems.push({
        id: `place-vocabulary-r${rung}-${i + 1}`,
        rung,
        prompt: 'What does this word mean?',
        ja: written,
        choices: distinct([meaning, ...others.map((o) => cleanGloss(o.senses[0]!.gloss[0]!))]),
        answer: 0,
        explanation: `${written}${w.k[0] ? ` (${w.r[0]})` : ''}: ${w.senses[0]!.gloss.slice(0, 3).map(cleanGloss).join(', ')}.`,
      });
    } else {
      vocabItems.push({
        id: `place-vocabulary-r${rung}-${i + 1}`,
        rung,
        prompt: `Which word means "${meaning}"?`,
        choices: distinct([written, ...others.map((o) => o.k[0] ?? o.r[0]!)]),
        answer: 0,
        explanation: `"${meaning}" is ${written}${w.k[0] ? ` (${w.r[0]})` : ''}.`,
      });
    }
  });
}

function write(track: 'kanji' | 'vocabulary', items: PlacementItem[], note: string) {
  const bank = PlacementBank.parse({ schemaVersion: 1, track, origin: 'generated', note, items: items.filter((it) => it.choices.length >= 4) });
  writeFileSync(join(root, `content/placement/${track}.json`), `${JSON.stringify(bank, null, 2)}\n`);
  const per = new Map<number, number>();
  for (const it of bank.items) per.set(it.rung, (per.get(it.rung) ?? 0) + 1);
  console.log(`${track}: ${bank.items.length} items`, Object.fromEntries(per));
}

write('kanji', kanjiItems, 'Generated from KANJIDIC2 and JMdict by scripts/build-placement.ts. Rungs follow newspaper frequency split at the ladder targets.');
write('vocabulary', vocabItems, 'Generated from JMdict by scripts/build-placement.ts. Rungs follow JMdict frequency bands split at the ladder targets.');
