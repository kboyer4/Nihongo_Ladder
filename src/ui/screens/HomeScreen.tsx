import { LADDER } from '../../config/ladder';
import type { LoadedContent } from '../../content/loader';
import { PLACED_TRACKS, type PlacedTrack } from '../../content/schema';
import { normaliseTrackRungs, overallRung } from '../../core/ladder';
import type { Profile } from '../lib/backend';

const TRACK_LABELS: Record<PlacedTrack, string> = {
  kanji: 'Kanji',
  vocabulary: 'Vocabulary',
  grammar: 'Grammar',
  listening: 'Listening',
  speaking: 'Speaking',
  reading: 'Reading',
  writing: 'Writing',
};

export function HomeScreen({ content, profile }: { content: LoadedContent | null; profile: Profile | null }) {
  if (!profile || !content) return <p className="text-stone-500">Loading…</p>;
  const rungs = normaliseTrackRungs(profile.trackRungs);
  const overall = overallRung(rungs);
  const info = LADDER[overall - 1]!;
  const loaded = new Set(content.packs.map((p) => p.rung.id));

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 flex items-end justify-between gap-6">
        <div>
          <p className="text-sm text-stone-500">Overall rung (your lowest track)</p>
          <h1 className="text-3xl font-semibold">
            Rung {overall} · {info.jlpt}{' '}
            <span className="text-lg font-normal text-stone-500">
              CEFR {info.cefr.from === info.cefr.to ? info.cefr.from : `${info.cefr.from} to ${info.cefr.to}`}
            </span>
          </h1>
        </div>
        <p className="text-sm text-stone-500">Daily session: {profile.dailyMinutes} minutes</p>
      </header>

      {!profile.placed && (
        <div className="mb-8 rounded-lg border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
          <h2 className="font-semibold">Placement comes next</h2>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
            Each track will be placed on its own with a short adaptive test (Milestone 2). Until then every track starts at Rung 1.
          </p>
        </div>
      )}

      <section aria-labelledby="ladders" className="mb-10">
        <h2 id="ladders" className="mb-4 text-lg font-semibold">Skill ladders</h2>
        <div className="grid grid-cols-7 gap-3">
          {PLACED_TRACKS.map((t) => (
            <TrackLadder key={t} label={TRACK_LABELS[t]} rung={rungs[t]} />
          ))}
        </div>
      </section>

      <section aria-labelledby="packs">
        <h2 id="packs" className="mb-3 text-lg font-semibold">Content packs</h2>
        <ul className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
          {LADDER.map((r) => (
            <li key={r.id} className="flex items-center justify-between rounded-md border border-stone-200 bg-white px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
              <span>
                Rung {r.id} · {r.jlpt}
              </span>
              <span className={loaded.has(r.id) ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-400'}>
                {loaded.has(r.id) ? 'loaded' : 'not built yet'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function TrackLadder({ label, rung }: { label: string; rung: number }) {
  return (
    <figure className="flex flex-col items-center rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
      <ol className="flex w-full flex-col-reverse gap-1" aria-label={`${label}: rung ${rung} of 12`}>
        {LADDER.map((r) => (
          <li
            key={r.id}
            title={`Rung ${r.id} · ${r.jlpt}`}
            className={`h-2.5 rounded-sm ${
              r.id < rung ? 'bg-stone-400 dark:bg-stone-500' : r.id === rung ? 'bg-hinomaru' : 'bg-stone-100 dark:bg-stone-800'
            }`}
          />
        ))}
      </ol>
      <figcaption className="mt-3 text-center text-sm">
        <span className="block font-medium">{label}</span>
        <span className="text-stone-500">Rung {rung}</span>
      </figcaption>
    </figure>
  );
}
