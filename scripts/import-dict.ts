/**
 * Import pipeline: JMdict + KANJIDIC2 (EDRDG), KanjiVG and Kanjium pitch accents
 * → trimmed JSON in content/dict/. Run scripts/fetch-sources.sh first.
 *
 *   npm run import:dict
 *
 * Output (all read-only at runtime, bundled with the app):
 *   content/dict/kanji.json    jōyō kanji: meanings, readings, strokes count, components
 *   content/dict/words.json    common JMdict entries with pitch accent where known
 *   content/dict/strokes.json  KanjiVG stroke paths for jōyō kanji and kana
 *   content/dict/tags.json     JMdict tag codes used above → descriptions
 * and updates version/retrieved fields in content/SOURCES.json.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import {
  isCommonEntry,
  isJoyo,
  jmdictEntries,
  kanjidicChars,
  kanjidicHeader,
  kanjiVgFileName,
  parseAccents,
  parseDtdEntities,
  parseJmdictEntry,
  parseKanjidicChar,
  parseKanjiVg,
  type JmdictEntry,
} from './lib/dict-parse';
import { orderKanji, orderWords } from './lib/curriculum-order';
import { LADDER } from '../src/config/ladder';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(root, 'scripts', '.cache');
const out = join(root, 'content', 'dict');

/** Trim limits: keep the files small enough to bundle. */
const MAX_SENSES = 4;
const MAX_GLOSSES = 4;
const MAX_FORMS = 3;

function need(path: string): string {
  if (!existsSync(path)) {
    console.error(`Missing ${path}. Run scripts/fetch-sources.sh first.`);
    process.exit(1);
  }
  return path;
}

function gitHead(dir: string): { commit: string; date: string } {
  const [commit = '?', date = '?'] = execFileSync('git', ['-C', dir, 'log', '-1', '--format=%H %cs'], { encoding: 'utf8' }).trim().split(' ');
  return { commit, date };
}

function writeJson(name: string, value: unknown): void {
  const path = join(out, name);
  writeFileSync(path, `${JSON.stringify(value)}\n`);
  console.log(`  wrote ${path.replace(`${root}/`, '')} (${(readFileSync(path).length / 1024).toFixed(0)} KiB)`);
}

const today = new Date().toISOString().slice(0, 10);
mkdirSync(out, { recursive: true });

// --- KANJIDIC2 -------------------------------------------------------------
console.log('KANJIDIC2…');
const kanjidicXml = gunzipSync(readFileSync(need(join(cache, 'kanjidic2.xml.gz')))).toString('utf8');
const kdHeader = kanjidicHeader(kanjidicXml);
const joyo = [...kanjidicChars(kanjidicXml)].map(parseKanjidicChar).filter(isJoyo);

// --- KanjiVG -----------------------------------------------------------------
console.log('KanjiVG…');
const kvgDir = need(join(cache, 'kanjivg', 'kanji'));
const strokes: Record<string, string[]> = {};
const components = new Map<string, string[]>();
const kanaChars: string[] = [];
for (let cp = 0x3041; cp <= 0x3096; cp++) kanaChars.push(String.fromCodePoint(cp));
for (let cp = 0x30a1; cp <= 0x30fa; cp++) kanaChars.push(String.fromCodePoint(cp));
kanaChars.push('ー');
let missingStrokes = 0;
for (const ch of [...joyo.map((k) => k.char), ...kanaChars]) {
  const file = join(kvgDir, kanjiVgFileName(ch));
  if (!existsSync(file)) {
    missingStrokes += 1;
    continue;
  }
  const parsed = parseKanjiVg(readFileSync(file, 'utf8'));
  strokes[ch] = parsed.strokes.map((d) => d.replace(/(\d)\.(\d\d)\d+/gu, '$1.$2'));
  components.set(ch, parsed.components);
}

const kanjiTargets = LADDER.map((r) => r.targets.kanji);
const wordTargets = LADDER.map((r) => r.targets.words);
const kanjiOut = orderKanji(joyo, kanjiTargets)
  .map((k) => ({
    rung: k.rung,
    char: k.char,
    grade: k.grade,
    strokeCount: k.strokeCount,
    freq: k.freq,
    jlptOld: k.jlptOld,
    radical: k.radical,
    onyomi: k.onyomi,
    kunyomi: k.kunyomi,
    meanings: k.meanings,
    components: components.get(k.char) ?? [],
  }));

// --- Kanjium pitch accents ---------------------------------------------------
console.log('Kanjium accents…');
const accents = parseAccents(readFileSync(need(join(cache, 'kanjium', 'data', 'source_files', 'raw', 'accents.txt')), 'utf8'));

// --- JMdict ------------------------------------------------------------------
console.log('JMdict…');
const jmdictXml = gunzipSync(readFileSync(need(join(cache, 'JMdict_e.gz')))).toString('utf8');
const jmdictCreated = jmdictXml.match(/<!-- JMdict created: ([\d-]+) -->/u)?.[1] ?? '?';
const entities = parseDtdEntities(jmdictXml.slice(0, jmdictXml.indexOf('<JMdict>')));
const usedTags = new Set<string>();

function trimEntry(e: JmdictEntry) {
  const kanji = [...e.kanji].filter((k) => !k.info.includes('sK') && !k.info.includes('rK'));
  kanji.sort((a, b) => Number(b.common) - Number(a.common));
  const readings = [...e.readings].filter((r) => !r.info.includes('sk') && !r.info.includes('rk') && !r.info.includes('ok'));
  readings.sort((a, b) => Number(b.common) - Number(a.common));
  const k0 = kanji[0]?.text;
  const r0 = readings.find((r) => !k0 || r.restr.length === 0 || r.restr.includes(k0)) ?? readings[0];
  const senses = e.senses.slice(0, MAX_SENSES).map((s) => {
    for (const t of [...s.pos, ...s.misc, ...s.field, ...s.dial]) usedTags.add(t);
    const sense: Record<string, string[]> = { pos: s.pos, gloss: s.gloss.slice(0, MAX_GLOSSES) };
    if (s.misc.length) sense.misc = s.misc;
    if (s.field.length) sense.field = s.field;
    if (s.dial.length) sense.dial = s.dial;
    return sense;
  });
  const written = k0 ?? r0?.text ?? '';
  const pitch = r0 ? (accents.get(`${written}|${r0.text}`) ?? (k0 ? null : accents.get(`${r0.text}|${r0.text}`)) ?? null) : null;
  const nf = Math.min(...[...e.kanji, ...e.readings].map((f) => f.nf ?? 99));
  return {
    id: e.id,
    k: kanji.slice(0, MAX_FORMS).map((k) => k.text),
    r: readings.slice(0, MAX_FORMS).map((r) => r.text),
    pitch,
    nf: nf === 99 ? null : nf,
    senses,
  };
}

const words = [];
let withPitch = 0;
for (const block of jmdictEntries(jmdictXml)) {
  const e = parseJmdictEntry(block);
  if (!isCommonEntry(e)) continue;
  const w = trimEntry(e);
  if (w.r.length === 0) continue;
  if (w.pitch) withPitch += 1;
  words.push(w);
}
words.sort((a, b) => (a.nf ?? 99) - (b.nf ?? 99) || a.id - b.id);

// Curriculum order: rung per word (see scripts/lib/curriculum-order.ts).
const novelCounts = new Map<string, number>();
for (const line of readFileSync(need(join(cache, 'kanjium', 'data', 'source_files', 'raw', 'novels_freq.txt')), 'utf8').split('\n')) {
  const [w, c] = line.split('\t');
  if (w && c && !w.startsWith('#') && !novelCounts.has(w)) novelCounts.set(w, parseInt(c, 10));
}
const kanjiRung = new Map(kanjiOut.map((k) => [k.char, k.rung]));
const ordered = orderWords(
  words.map((w, i) => ({ ...w, written: w.k[0] ?? w.r[0]!, newsRank: i, novelCount: novelCounts.get(w.k[0] ?? w.r[0]!) ?? null })),
  kanjiRung,
  wordTargets,
).map(({ written: _w, newsRank: _n, novelCount: _c, ...w }) => w);

const tags: Record<string, string> = {};
for (const t of [...usedTags].sort()) tags[t] = entities.get(t) ?? t;

// --- Write -------------------------------------------------------------------
const kvg = gitHead(join(cache, 'kanjivg'));
const kanjium = gitHead(join(cache, 'kanjium'));
const meta = {
  generated: today,
  jmdict: { created: jmdictCreated, entries: words.length },
  kanjidic2: { ...kdHeader, kanji: kanjiOut.length },
  kanjivg: { ...kvg, chars: Object.keys(strokes).length },
  kanjium: { ...kanjium, withPitch },
};
writeJson('kanji.json', { meta, kanji: kanjiOut });
writeJson('words.json', { meta, words: ordered });
writeJson('strokes.json', { meta, viewBox: '0 0 109 109', strokes });
writeJson('tags.json', tags);

// Keep SOURCES.json versions in step with what was imported.
const sourcesPath = join(root, 'content', 'SOURCES.json');
const sources = JSON.parse(readFileSync(sourcesPath, 'utf8')) as { sources: { id: string; version: string; retrieved: string | null }[] };
const versions: Record<string, string> = {
  jmdict: `JMdict_e created ${jmdictCreated}`,
  kanjidic2: `file ${kdHeader.fileVersion}, database ${kdHeader.databaseVersion}, created ${kdHeader.created}`,
  kanjivg: `git ${kvg.commit.slice(0, 12)} (${kvg.date})`,
  kanjium: `git ${kanjium.commit.slice(0, 12)} (${kanjium.date})`,
};
for (const s of sources.sources) {
  const v = versions[s.id];
  if (v) {
    s.version = v;
    s.retrieved = today;
  }
}
writeFileSync(sourcesPath, `${JSON.stringify(sources, null, 2)}\n`);

console.log(
  `Done: ${kanjiOut.length} jōyō kanji, ${words.length} common words (${withPitch} with pitch), ` +
    `${Object.keys(strokes).length} stroke sets (${missingStrokes} characters had no KanjiVG file).`,
);
