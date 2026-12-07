/**
 * Pack loader: validates each pack with Zod, then checks references across the whole set.
 * The app refuses to load any pack that fails (Architecture rule 5).
 * No React or Tauri imports, so scripts and tests use it directly.
 */
import { z } from 'zod';
import { Pack, PlacementBank, SourcesFile, type Pack as PackT, type PlacementBank as PlacementBankT } from './schema';

export interface PackError {
  /** Where the pack came from (file path or label). */
  source: string;
  /** Path inside the pack, e.g. "words[3].pitchPattern.type". */
  path: string;
  message: string;
}

export type PackResult = { ok: true; pack: PackT } | { ok: false; errors: PackError[] };

function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = '';
  for (const part of path) {
    if (typeof part === 'number') out += `[${part}]`;
    else out += out ? `.${String(part)}` : String(part);
  }
  return out || '(root)';
}

function zodErrors(source: string, error: z.ZodError): PackError[] {
  return error.issues.map((issue) => ({ source, path: formatPath(issue.path), message: issue.message }));
}

/** Parse and validate one pack from raw JSON text or an already-parsed value. */
export function validatePack(source: string, raw: unknown): PackResult {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch (e) {
      return { ok: false, errors: [{ source, path: '(root)', message: `not valid JSON: ${(e as Error).message}` }] };
    }
  }
  const parsed = Pack.safeParse(value);
  if (!parsed.success) return { ok: false, errors: zodErrors(source, parsed.error) };
  const errors = checkPackInternal(source, parsed.data);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, pack: parsed.data };
}

/** Checks that only need one pack: rung bookkeeping and test/lesson wiring. */
function checkPackInternal(source: string, pack: PackT): PackError[] {
  const errors: PackError[] = [];
  const err = (path: string, message: string) => errors.push({ source, path, message });
  const rungId = pack.rung.id;

  pack.lessons.forEach((l, i) => {
    if (l.rungId !== rungId) err(`lessons[${i}].rungId`, `lesson ${l.id} says rung ${l.rungId} but sits in the rung ${rungId} pack`);
  });
  pack.japanNotes.forEach((n, i) => {
    if (n.rungId !== rungId) err(`japanNotes[${i}].rungId`, `note ${n.id} says rung ${n.rungId} but sits in the rung ${rungId} pack`);
  });
  pack.tests.forEach((t, i) => {
    if (t.rungId !== rungId) err(`tests[${i}].rungId`, `test ${t.id} says rung ${t.rungId} but sits in the rung ${rungId} pack`);
    if (t.kind !== 'mock' && t.track === null) err(`tests[${i}].track`, `${t.kind} tests belong to one track`);
  });

  const lessonIds = new Set(pack.lessons.map((l) => l.id));
  pack.rung.lessonIds.forEach((id, i) => {
    if (!lessonIds.has(id)) err(`rung.lessonIds[${i}]`, `lesson ${id} is listed but not in this pack`);
  });
  const listed = new Set(pack.rung.lessonIds);
  pack.lessons.forEach((l, i) => {
    if (!listed.has(l.id)) err(`lessons[${i}]`, `lesson ${l.id} is not listed in rung.lessonIds`);
  });

  const tests = new Map(pack.tests.map((t) => [t.id, t]));
  for (const [track, testId] of Object.entries(pack.rung.gateTestIds)) {
    const t = tests.get(testId);
    if (!t) err(`rung.gateTestIds.${track}`, `gate test ${testId} is not in this pack`);
    else if (t.kind !== 'gate' || t.track !== track) err(`rung.gateTestIds.${track}`, `${testId} is not the ${track} gate test`);
  }
  return errors;
}

/** Checks that need every pack: unique ids and references that may cross rungs. */
export function validatePackSet(packs: ReadonlyArray<{ source: string; pack: PackT }>): PackError[] {
  const errors: PackError[] = [];
  const owner = new Map<string, string>();
  const rungs = new Map<number, string>();

  for (const { source, pack } of packs) {
    const prior = rungs.get(pack.rung.id);
    if (prior) errors.push({ source, path: 'rung.id', message: `rung ${pack.rung.id} is also defined in ${prior}` });
    rungs.set(pack.rung.id, source);

    const all = [
      ...pack.lessons, ...pack.kana, ...pack.kanji, ...pack.words, ...pack.grammar,
      ...pack.sentences, ...pack.japanNotes, ...pack.exercises, ...pack.tests, ...pack.rung.canDo,
    ];
    for (const item of all) {
      const where = owner.get(item.id);
      if (where) errors.push({ source, path: item.id, message: `duplicate id ${item.id} (also in ${where})` });
      else owner.set(item.id, source);
    }
  }

  const exists = (id: string) => owner.has(id);
  for (const { source, pack } of packs) {
    const ref = (path: string, id: string) => {
      if (!exists(id)) errors.push({ source, path, message: `unknown id ${id}` });
    };
    pack.lessons.forEach((l, i) => {
      l.itemIds.forEach((id, j) => ref(`lessons[${i}].itemIds[${j}]`, id));
      l.exerciseIds.forEach((id, j) => ref(`lessons[${i}].exerciseIds[${j}]`, id));
    });
    pack.kanji.forEach((k, i) => k.exampleWordIds.forEach((id, j) => ref(`kanji[${i}].exampleWordIds[${j}]`, id)));
    pack.words.forEach((w, i) => w.sentenceIds.forEach((id, j) => ref(`words[${i}].sentenceIds[${j}]`, id)));
    pack.grammar.forEach((g, i) => {
      g.sentenceIds.forEach((id, j) => ref(`grammar[${i}].sentenceIds[${j}]`, id));
      g.contrastWithIds.forEach((id, j) => ref(`grammar[${i}].contrastWithIds[${j}]`, id));
    });
    pack.japanNotes.forEach((n, i) => n.keyTermIds.forEach((id, j) => ref(`japanNotes[${i}].keyTermIds[${j}]`, id)));
    pack.exercises.forEach((e, i) => e.itemIds.forEach((id, j) => ref(`exercises[${i}].itemIds[${j}]`, id)));
    pack.tests.forEach((t, i) =>
      t.sections.forEach((s, j) => s.exerciseIds.forEach((id, k) => ref(`tests[${i}].sections[${j}].exerciseIds[${k}]`, id))),
    );
  }
  return errors;
}

export interface LoadedContent {
  packs: PackT[];
  errors: PackError[];
}

/**
 * Validate every pack and the set as a whole. A pack with its own errors is refused,
 * and so is any pack whose references only resolve into a refused pack (repeated
 * until nothing changes), since a broken reference could attach review history to
 * the wrong item. The rest still load.
 */
export function loadPacks(inputs: ReadonlyArray<{ source: string; raw: unknown }>): LoadedContent {
  let good: { source: string; pack: PackT }[] = [];
  const errors: PackError[] = [];
  for (const { source, raw } of inputs) {
    const r = validatePack(source, raw);
    if (r.ok) good.push({ source, pack: r.pack });
    else errors.push(...r.errors);
  }
  for (;;) {
    const setErrors = validatePackSet(good);
    if (setErrors.length === 0) break;
    const bad = new Set(setErrors.map((e) => e.source));
    errors.push(...setErrors);
    good = good.filter((g) => !bad.has(g.source));
  }
  return { packs: good.map((g) => g.pack).sort((a, b) => a.rung.id - b.rung.id), errors };
}

export function validateSources(raw: unknown): { ok: true; value: z.infer<typeof SourcesFile> } | { ok: false; errors: PackError[] } {
  const parsed = SourcesFile.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, errors: zodErrors('SOURCES.json', parsed.error) };
}

/** One readable line per error, for the UI and the validation script. */
export function formatPackError(e: PackError): string {
  return `${e.source} → ${e.path}: ${e.message}`;
}

export function validatePlacementBank(source: string, raw: unknown): { ok: true; bank: PlacementBankT } | { ok: false; errors: PackError[] } {
  const parsed = PlacementBank.safeParse(raw);
  return parsed.success ? { ok: true, bank: parsed.data } : { ok: false, errors: zodErrors(source, parsed.error) };
}
