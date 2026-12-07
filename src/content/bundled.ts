/**
 * Packs bundled with the app at build time (read-only). Vite inlines them; nothing is fetched.
 */
import sourcesJson from '../../content/SOURCES.json';
import { loadPacks, validatePlacementBank, validateSources, type LoadedContent, type PackError } from './loader';
import type { PlacementBank, SourceEntry } from './schema';

const packModules = import.meta.glob<{ default: unknown }>('../../content/rung-*/pack.json');

export async function loadBundledPacks(): Promise<LoadedContent> {
  const entries = Object.entries(packModules).sort(([a], [b]) => a.localeCompare(b));
  const inputs = await Promise.all(
    entries.map(async ([path, load]) => ({
      source: path.replace(/^(\.\.\/)+/u, ''),
      raw: (await load()).default,
    })),
  );
  return loadPacks(inputs);
}

export function bundledSources(): { sources: SourceEntry[]; error: string | null } {
  const r = validateSources(sourcesJson);
  return r.ok ? { sources: r.value.sources, error: null } : { sources: [], error: r.errors.map((e) => `${e.path}: ${e.message}`).join('; ') };
}

const bankModules = import.meta.glob<{ default: unknown }>('../../content/placement/*.json');

/** Placement banks by track; a bank that fails validation is left out and reported. */
export async function loadPlacementBanks(): Promise<{ banks: Map<string, PlacementBank>; errors: PackError[] }> {
  const banks = new Map<string, PlacementBank>();
  const errors: PackError[] = [];
  for (const [path, load] of Object.entries(bankModules)) {
    const source = path.replace(/^(\.\.\/)+/u, '');
    const r = validatePlacementBank(source, (await load()).default);
    if (r.ok) banks.set(r.bank.track, r.bank);
    else errors.push(...r.errors);
  }
  return { banks, errors };
}
