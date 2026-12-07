import { tuning } from '../../config/tuning';
import type { JapanNote } from '../../content/schema';
import { Badge } from '../components/ItemCard';

const TRACK_NAMES: Record<string, string> = {
  culture: 'Culture',
  etiquette: 'Etiquette and social rules',
  law: 'Law and rules',
  history: 'History',
  dailyLife: 'Daily life',
  society: 'Society and modern Japan',
};

/** True when a sourced card is older than the review window (Japan knowledge rule 1). */
export function needsCheck(note: JapanNote, now = Date.now()): boolean {
  if (!note.asOf) return false;
  const asOf = new Date(`${note.asOf}T00:00:00`);
  asOf.setMonth(asOf.getMonth() + tuning.japanNotes.reviewAfterMonths);
  return now > asOf.getTime();
}

/** One Japan Notes card, with its source and as-of date when it states laws, rules or figures. */
export function NoteCard({ note }: { note: JapanNote }) {
  return (
    <article className="space-y-4 rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{TRACK_NAMES[note.track] ?? note.track}</Badge>
        <Badge>Rung {note.rungId}</Badge>
        {needsCheck(note) && <Badge tone="amber">Check for changes: over {tuning.japanNotes.reviewAfterMonths} months old</Badge>}
      </div>
      <h2 className="text-xl font-semibold" lang="ja">
        {note.title}
      </h2>
      {note.bodyEn && <div className="space-y-3 leading-relaxed whitespace-pre-line">{note.bodyEn}</div>}
      {note.bodyJa && (
        <div lang="ja" className="space-y-3 text-lg leading-loose whitespace-pre-line">
          {note.bodyJa}
        </div>
      )}
      {note.perspectives && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Documented perspectives (this topic is contested)</h3>
          {note.perspectives.map((p) => (
            <div key={p.label} className="rounded-md bg-stone-50 p-3 text-sm dark:bg-stone-800">
              <p className="font-medium">{p.label}</p>
              <p>{p.summary}</p>
              <p className="font-mono text-xs break-all text-stone-500">{p.sourceUrl}</p>
            </div>
          ))}
        </section>
      )}
      {note.sourceUrl && (
        <p className="text-xs text-stone-500">
          Source: <span className="font-mono break-all">{note.sourceUrl}</span>
          {note.asOf && <> · as of {note.asOf}</>}
        </p>
      )}
    </article>
  );
}
