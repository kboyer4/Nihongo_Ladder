import type { PackError } from '../../content/loader';

/** Shown whenever a content pack is refused, so a bad pack is never silently skipped. */
export function ContentErrors({ errors }: { errors: PackError[] }) {
  const bySource = new Map<string, PackError[]>();
  for (const e of errors) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e]);
  return (
    <section role="alert" className="mb-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <h2 className="font-semibold">
        {bySource.size === 1 ? 'A content pack was' : `${bySource.size} content packs were`} refused because {bySource.size === 1 ? 'it' : 'they'} failed
        validation
      </h2>
      <p className="mt-1">Lessons from these packs are not shown. Your progress is untouched.</p>
      {[...bySource].map(([source, errs]) => (
        <div key={source} className="mt-3">
          <p className="font-mono text-xs font-semibold">{source}</p>
          <ul className="mt-1 list-disc pl-5">
            {errs.slice(0, 10).map((e, i) => (
              <li key={i}>
                <code className="text-xs">{e.path}</code>: {e.message}
              </li>
            ))}
            {errs.length > 10 && <li>…and {errs.length - 10} more</li>}
          </ul>
        </div>
      ))}
    </section>
  );
}
