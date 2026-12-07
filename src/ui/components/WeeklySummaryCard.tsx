import { weeklySummary } from '../../core/weekly';
import type { AppData } from '../lib/appData';
import { trackLabel } from '../lib/labels';

/** This week at a glance (Session builder rule 8). Streaks are shown, never used against you. */
export function WeeklySummaryCard({ data }: { data: AppData }) {
  const w = weeklySummary({
    now: Date.now(),
    logs: data.logs,
    cards: data.cards,
    sessions: data.sessions,
    index: data.index,
    trackRungs: Object.fromEntries(Object.entries(data.tracks).map(([t, p]) => [t, p.rung])) as Parameters<typeof weeklySummary>[0]['trackRungs'],
  });
  const stats: [string, string][] = [
    ['Reviews done', String(w.reviewsDone)],
    ['Retention', w.retention === null ? '—' : `${Math.round(w.retention * 100)}%`],
    ['Words known', String(w.wordsKnown)],
    ['Kanji known', String(w.kanjiKnown)],
    ['New items', String(w.newItemsLearned)],
    ['Time studied', `${w.minutesStudied} min`],
    ['Days studied', `${w.daysStudied} of 7`],
    ['Current streak', w.streak ? `${w.streak} day${w.streak === 1 ? '' : 's'}` : '—'],
  ];
  return (
    <section className="space-y-4" data-testid="weekly">
      <h2 className="text-lg font-semibold">This week</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
            <dt className="text-xs text-stone-500">{k}</dt>
            <dd className="text-xl font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-stone-500">Missing a day never costs you anything: a streak just starts again, and all progress stays.</p>
      <div>
        <h3 className="text-sm font-medium">Progress to the next gate</h3>
        <ul className="mt-2 space-y-1 text-sm">
          {w.gateProgress.map((g) => (
            <li key={g.track} className="flex items-center gap-3">
              <span className="w-24 text-stone-600 dark:text-stone-400">{trackLabel(g.track)}</span>
              <span className="w-16 text-stone-500">Rung {g.rung}</span>
              {g.reviewShare === null ? (
                <span className="flex-1 text-xs text-stone-500">No lessons on this rung yet</span>
              ) : (
                <>
                  <span className="h-2 flex-1 overflow-hidden rounded bg-stone-200 dark:bg-stone-800" role="progressbar" aria-valuenow={Math.round(g.reviewShare * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${trackLabel(g.track)} items in long-term review`}>
                    <span className="block h-full bg-emerald-600" style={{ width: `${Math.round(g.reviewShare * 100)}%` }} />
                  </span>
                  <span className="w-12 text-right text-stone-500">{Math.round(g.reviewShare * 100)}%</span>
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-stone-500">Share of each rung’s items in long-term review; a gate opens at 90% once its lessons are done.</p>
      </div>
    </section>
  );
}
