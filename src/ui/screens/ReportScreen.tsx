import { LADDER } from '../../config/ladder';
import { buildReport, canDoStatuses } from '../../core/report';
import { WeeklySummaryCard } from '../components/WeeklySummaryCard';
import type { AppData } from '../lib/appData';
import { trackLabel } from '../lib/labels';

/** A school-style report: level per skill, strengths, next targets, and every can-do statement. */
export function ReportScreen({ data }: { data: AppData }) {
  const kanaPassed = data.profile.settings.kanaCheckPassed === true;
  const report = buildReport(data.content.packs, data.tracks, kanaPassed);
  const statuses = canDoStatuses(data.content.packs, data.tracks, kanaPassed);
  const byRung = new Map<number, typeof statuses>();
  for (const s of statuses) byRung.set(s.rung, [...(byRung.get(s.rung) ?? []), s]);

  return (
    <div className="mx-auto max-w-4xl space-y-10">
      <header>
        <h1 className="text-2xl font-semibold">Progress report</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          Levels follow the CEFR, as at Ladder English. A skill shows the level of the last rung it has climbed past.
        </p>
      </header>

      <WeeklySummaryCard data={data} />

      <table className="w-full text-sm">
        <thead className="text-left text-stone-500">
          <tr>
            <th className="py-2 font-medium">Skill</th>
            <th className="font-medium">Rung</th>
            <th className="font-medium">JLPT</th>
            <th className="font-medium">CEFR shown</th>
            <th className="font-medium">Can-do met</th>
            <th className="font-medium">Next target</th>
          </tr>
        </thead>
        <tbody>
          {report.skills.map((s) => (
            <tr key={s.track} className="border-t border-stone-200 align-top dark:border-stone-800">
              <td className="py-2 font-medium">
                {trackLabel(s.track)}
                {data.profile.placement[s.track]?.method === 'estimated' && <span className="ml-1 text-xs text-stone-500">(est.)</span>}
              </td>
              <td>{s.rung}</td>
              <td>{s.jlpt}</td>
              <td>{s.cefr}</td>
              <td>
                {s.metCount}/{s.totalCount}
              </td>
              <td className="max-w-xs text-stone-600 dark:text-stone-400">{s.nextTargets[0] ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="grid grid-cols-2 gap-6 text-sm">
        <div>
          <h2 className="font-semibold">Strengths</h2>
          <p className="mt-1 text-stone-600 dark:text-stone-400">{report.strengths.length ? report.strengths.map(trackLabel).join(', ') : 'Even across all skills so far.'}</p>
        </div>
        <div>
          <h2 className="font-semibold">Focus next</h2>
          <p className="mt-1 text-stone-600 dark:text-stone-400">
            {report.focus.map(trackLabel).join(', ')} {report.focus.length === 1 ? 'is' : 'are'} on Rung {report.overallRung}, which sets your
            overall rung.
          </p>
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Can-do statements</h2>
        <div className="space-y-6">
          {[...byRung].map(([rung, items]) => (
            <div key={rung}>
              <h3 className="text-sm font-medium text-stone-500">
                Rung {rung} · {LADDER[rung - 1]!.jlpt}
              </h3>
              <ul className="mt-2 space-y-1 text-sm">
                {items.map((s) => (
                  <li key={s.id} className="flex gap-2">
                    <span aria-label={s.met ? 'met' : 'not yet'} className={s.met ? 'text-emerald-600' : 'text-stone-300 dark:text-stone-600'}>
                      {s.met ? '✓' : '○'}
                    </span>
                    <span className="w-20 shrink-0 text-stone-500">{trackLabel(s.track)}</span>
                    <span>{s.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
