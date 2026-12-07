import { useCallback, useState } from 'react';
import { LADDER } from '../../config/ladder';
import { PLACED_TRACKS, type PlacedTrack } from '../../content/schema';
import {
  answerPlacement,
  DERIVED_FROM,
  estimateUntested,
  nextItemId,
  startPlacement,
  summarise,
  type PlacementResult,
  type PlacementState,
} from '../../core/placement';
import { ChoiceQuestion } from '../components/ChoiceQuestion';
import type { Actions, AppData } from '../lib/appData';
import { trackLabel } from '../lib/labels';

export function PlacementScreen({ data, actions, onDone }: { data: AppData; actions: Actions; onDone: () => void }) {
  const [running, setRunning] = useState<PlacementState | null>(null);
  const [results, setResults] = useState<PlacementResult[]>([]);
  const [saving, setSaving] = useState(false);

  const testedTracks = PLACED_TRACKS.filter((t) => data.banks.has(t));
  const resultFor = (t: PlacedTrack) => results.find((r) => r.track === t);
  const previous = data.profile.placement;

  const start = (track: PlacedTrack) => setRunning(startPlacement(track, data.banks.get(track)!.items));

  const onAnswer = useCallback(
    (correct: boolean) => {
      if (!running) return;
      const next = answerPlacement(running, nextItemId(running)!, correct);
      if (next.result === null) {
        setRunning(next);
        return;
      }
      const sum = summarise(next);
      setResults((rs) => [
        ...rs.filter((r) => r.track !== sum.track),
        { track: sum.track, rung: sum.rung, method: 'test', asked: sum.asked, correct: sum.correct },
      ]);
      setRunning(null);
    },
    [running],
  );

  if (running) {
    const id = nextItemId(running)!;
    const item = data.banks.get(running.track)!.items.find((i) => i.id === id)!;
    const info = LADDER[running.rung - 1]!;
    return (
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-baseline justify-between">
          <h1 className="text-xl font-semibold">{trackLabel(running.track)} placement</h1>
          <button type="button" onClick={() => setRunning(null)} className="text-sm text-stone-500 underline">
            Stop
          </button>
        </div>
        <p className="mb-4 text-sm text-stone-600 dark:text-stone-400">
          Testing Rung {running.rung} ({info.jlpt}) · question {running.block.length + 1} of up to {running.blockSize} · {running.history.length} answered
          so far. Climbs while you score 85% or more.
        </p>
        <ChoiceQuestion
          questionKey={item.id}
          prompt={item.prompt}
          ja={item.ja}
          choices={item.choices}
          answer={item.answer}
          explanation={item.explanation}
          onDone={onAnswer}
        />
      </div>
    );
  }

  const estimatesPreview = estimateUntested({
    ...previous,
    ...Object.fromEntries(results.map((r) => [r.track, { ...r, at: 0 }])),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Placement</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          Each track is placed on its own. Questions climb rung by rung while you score 85% or more; a miss early on steps down. Rungs below
          your placement are not skipped: their items come back later as quick &ldquo;verify&rdquo; reviews.
        </p>
      </header>

      <ul className="space-y-3">
        {testedTracks.map((t) => {
          const r = resultFor(t);
          const prev = previous[t];
          return (
            <li key={t} className="flex items-center justify-between rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
              <div>
                <p className="font-medium">{trackLabel(t)}</p>
                <p className="text-sm text-stone-500">
                  {r
                    ? `Result: Rung ${r.rung} (${LADDER[r.rung - 1]!.jlpt}) · ${r.correct}/${r.asked} correct`
                    : prev
                      ? `Placed earlier on Rung ${prev.rung} (${prev.method === 'test' ? 'tested' : 'estimated'})`
                      : `${data.banks.get(t)!.items.length} questions available · usually 10–30 asked`}
                </p>
              </div>
              <button type="button" onClick={() => start(t)} className="rounded-md bg-stone-900 px-4 py-2 text-sm text-white dark:bg-stone-100 dark:text-stone-900">
                {r || prev ? 'Retake' : 'Start'}
              </button>
            </li>
          );
        })}
      </ul>

      <section className="rounded-lg border border-dashed border-stone-300 p-4 text-sm dark:border-stone-700">
        <h2 className="font-medium">Estimated for now</h2>
        <p className="mt-1 text-stone-600 dark:text-stone-400">
          Listening, speaking, reading and writing get their own placement tests with their content. Until then they are estimated from your
          tested tracks, and you can move any of them lower on the Ladders screen.
        </p>
        <ul className="mt-2 grid grid-cols-2 gap-1">
          {(Object.keys(DERIVED_FROM) as PlacedTrack[]).map((t) => {
            const e = estimatesPreview.find((x) => x.track === t);
            return (
              <li key={t}>
                {trackLabel(t)}: {e ? `Rung ${e.rung}` : `needs ${DERIVED_FROM[t]!.map(trackLabel).join(' and ')}`}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="flex justify-end gap-3">
        <button
          type="button"
          disabled={results.length === 0 || saving}
          onClick={async () => {
            setSaving(true);
            await actions.savePlacement(results);
            setSaving(false);
            setResults([]);
            onDone();
          }}
          className="rounded-md bg-hinomaru px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {saving ? 'Saving…' : `Save ${results.length} result${results.length === 1 ? '' : 's'} and see my ladders`}
        </button>
      </div>
    </div>
  );
}
