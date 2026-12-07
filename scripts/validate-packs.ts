/**
 * Validate every content pack and SOURCES.json before committing.
 *
 *   npm run validate:content            errors fail; missing audio is a warning
 *   npm run validate:content -- --strict  missing audio fails too (from Milestone 4)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LADDER } from '../src/config/ladder';
import { formatPackError, loadPacks, validateSources } from '../src/content/loader';
import type { Pack } from '../src/content/schema';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'content');
const strict = process.argv.includes('--strict');

const dirs = readdirSync(contentDir).filter((d) => /^rung-\d\d$/u.test(d)).sort();
const inputs = dirs.map((d) => {
  const source = `content/${d}/pack.json`;
  return { source, raw: readFileSync(join(root, source), 'utf8') };
});

const { packs, errors } = loadPacks(inputs);
const warnings: string[] = [];

for (const pack of packs) {
  const expected = LADDER[pack.rung.id - 1];
  const dir = `rung-${String(pack.rung.id).padStart(2, '0')}`;
  if (!dirs.includes(dir)) errors.push({ source: dir, path: 'rung.id', message: `pack for rung ${pack.rung.id} is not in ${dir}/` });
  if (expected && (expected.targets.kanji !== pack.rung.targets.kanji || expected.targets.words !== pack.rung.targets.words)) {
    warnings.push(`rung ${pack.rung.id}: targets differ from src/config/ladder.ts`);
  }
  for (const ref of audioRefs(pack)) {
    if (!existsSync(join(contentDir, ref))) warnings.push(`rung ${pack.rung.id}: missing audio ${ref}`);
  }
}

const sources = validateSources(JSON.parse(readFileSync(join(contentDir, 'SOURCES.json'), 'utf8')));
if (!sources.ok) errors.push(...sources.errors);

function audioRefs(pack: Pack): string[] {
  return [
    ...pack.kana.map((k) => k.audioRef),
    ...pack.words.map((w) => w.audioRef),
    ...pack.sentences.map((s) => s.audioRef),
  ];
}

const missingAudio = warnings.filter((w) => w.includes('missing audio')).length;
for (const w of warnings.filter((x) => !x.includes('missing audio'))) console.warn(`warning: ${w}`);
if (missingAudio > 0) console.warn(`warning: ${missingAudio} audio files not generated yet`);
for (const e of errors) console.error(`error: ${formatPackError(e)}`);

const failed = errors.length > 0 || (strict && missingAudio > 0);
console.log(`${packs.length}/${inputs.length} packs valid, ${errors.length} errors, ${warnings.length} warnings`);
process.exit(failed ? 1 : 0);
