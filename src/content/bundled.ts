/**
 * Packs bundled with the app at build time (read-only). Vite inlines them; nothing is fetched.
 */
import sourcesJson from '../../content/SOURCES.json';
import { loadPacks, validateSources, type LoadedContent } from './loader';
import type { SourceEntry } from './schema';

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
