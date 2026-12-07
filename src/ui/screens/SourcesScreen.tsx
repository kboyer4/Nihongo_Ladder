import { bundledSources } from '../../content/bundled';

/** Every dataset, voice, model and library with its license and credit line. */
export function SourcesScreen() {
  const { sources, error } = bundledSources();
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-2xl font-semibold">Sources and licences</h1>
      <p className="mb-6 text-sm text-stone-600 dark:text-stone-400">
        Language data comes from openly licensed sets. Lessons, explanations and Japan Notes are original writing.
      </p>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">SOURCES.json failed validation: {error}</p>}
      <ul className="space-y-4">
        {sources.map((s) => (
          <li key={s.id} className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{s.name}</h2>
              <span className="text-xs text-stone-500">
                {s.license} · {s.kind}
              </span>
            </div>
            <p className="mt-1 text-sm">{s.usedFor}</p>
            <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{s.credit}</p>
            <p className="mt-2 text-xs text-stone-500">
              Version {s.version}
              {s.retrieved ? ` · retrieved ${s.retrieved}` : ''}
              {s.homepage ? ` · ${s.homepage}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
