import { dueCards } from '../../core/session';
import { LADDER } from '../../config/ladder';
import { SESSION_LENGTHS_MINUTES } from '../../config/tuning';
import { PLACED_TRACKS, type PlacedTrack } from '../../content/schema';
import { gateStatus, mockExamsOffered, type GateStatus } from '../../core/gates';
import { overallRung } from '../../core/ladder';
import { canMoveTrackTo } from '../../core/placement';
import type { Actions, AppData } from '../lib/appData';
import { trackLabel } from '../lib/labels';

export function HomeScreen({
  data,
  actions,
  onPlace,
  onToday,
  onGate,
}: {
  data: AppData;
  actions: Actions;
  onPlace: () => void;
  onToday: () => void;
  onGate: (track: PlacedTrack, testId: string) => void;
}) {
  const { profile, tracks } = data;
  const rungs = Object.fromEntries(PLACED_TRACKS.map((t) => [t, tracks[t].rung])) as Record<PlacedTrack, number>;
  const overall = overallRung(rungs);
  const info = LADDER[overall - 1]!;
  const mocks = mockExamsOffered(rungs);
  const due = dueCards(data.cards, Date.now()).length;
  const tough = new Set(data.cards.filter((c) => c.leech).map((c) => c.itemId)).size;
  const lessonsPerRung = new Map(data.content.packs.map((p) => [p.rung.id, p.lessons.length]));

  const moveTrack = (track: PlacedTrack, rung: number) => {
    if (!canMoveTrackTo(rung, tracks[track].ceiling).ok) return;
    void actions.saveProfile({ trackRungs: { ...profile.trackRungs, [track]: rung } });
  };

  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm text-stone-500">Overall rung (your lowest track)</p>
          <h1 className="text-3xl font-semibold">
            Rung {overall} · {info.jlpt}{' '}
            <span className="text-lg font-normal text-stone-500">
              CEFR {info.cefr.from === info.cefr.to ? info.cefr.from : `${info.cefr.from} to ${info.cefr.to}`}
            </span>
          </h1>
        </div>
        <fieldset className="flex items-center gap-2 text-sm">
          <legend className="sr-only">Today&apos;s session length</legend>
          <span className="text-stone-500">Today:</span>
          {SESSION_LENGTHS_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={profile.dailyMinutes === m}
              onClick={() => void actions.saveProfile({ dailyMinutes: m })}
              className={`rounded-md border px-3 py-1.5 ${
                profile.dailyMinutes === m
                  ? 'border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900'
                  : 'border-stone-300 dark:border-stone-700'
              }`}
            >
              {m} min
            </button>
          ))}
        </fieldset>
      </header>

      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-stone-900 bg-stone-900 p-5 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900">
        <div>
          <h2 className="font-semibold">Today’s session · {profile.dailyMinutes} minutes</h2>
          <p className="mt-1 text-sm opacity-80" data-testid="due-count">
            {due === 0 ? 'No reviews due' : `${due} review${due === 1 ? '' : 's'} due`}, then new lessons, a skill drill and a Japan Notes card.
            {tough > 0 && ` ${tough} tough item${tough === 1 ? '' : 's'} waiting.`}
          </p>
        </div>
        <button type="button" onClick={onToday} className="shrink-0 rounded-md bg-hinomaru px-5 py-2 text-sm font-medium text-white" data-testid="start-today">
          Start today’s session
        </button>
      </div>

      {!profile.placed ? (
        <div className="mb-8 flex items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
          <div>
            <h2 className="font-semibold">Find your rung on each track</h2>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
              Short adaptive tests for kanji, vocabulary and grammar place each track separately. Until then every track sits on Rung 1.
            </p>
          </div>
          <button type="button" onClick={onPlace} className="shrink-0 rounded-md bg-hinomaru px-4 py-2 text-sm font-medium text-white">
            Start placement
          </button>
        </div>
      ) : null}

      {mocks.length > 0 && (
        <div className="mb-8 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm dark:border-emerald-800 dark:bg-emerald-950">
          Every track is past the end of JLPT {mocks.at(-1)}. A timed mock exam for it will be offered here once mock exams are written.
        </div>
      )}

      <section aria-labelledby="ladders" className="mb-10">
        <h2 id="ladders" className="mb-4 text-lg font-semibold">
          Skill ladders
        </h2>
        <div className="grid grid-cols-7 gap-3">
          {PLACED_TRACKS.map((t) => {
            const status = gateStatus({
              index: data.index,
              track: t,
              rung: tracks[t].rung,
              completedLessonIds: data.completedLessons,
              cardStates: data.cardStates,
              attempts: data.attempts,
              now: Date.now(),
            });
            return (
              <TrackLadder
                key={t}
                track={t}
                rung={tracks[t].rung}
                ceiling={tracks[t].ceiling}
                method={profile.placement[t]?.method}
                gate={status}
                onMove={(r) => moveTrack(t, r)}
                onGate={status.kind === 'ready' ? () => onGate(t, status.testId) : undefined}
              />
            );
          })}
        </div>
      </section>

      <section aria-labelledby="packs">
        <h2 id="packs" className="mb-3 text-lg font-semibold">
          Content
        </h2>
        <ul className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-3 2xl:grid-cols-4">
          {LADDER.map((r) => {
            const lessons = lessonsPerRung.get(r.id);
            return (
              <li key={r.id} className="flex items-center justify-between rounded-md border border-stone-200 bg-white px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
                <span>
                  Rung {r.id} · {r.jlpt}
                </span>
                <span className="text-stone-500">{lessons === undefined ? 'missing' : lessons === 0 ? 'can-do only' : `${lessons} lesson${lessons === 1 ? '' : 's'}`}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function TrackLadder({
  track,
  rung,
  ceiling,
  method,
  gate,
  onMove,
  onGate,
}: {
  track: PlacedTrack;
  rung: number;
  ceiling: number;
  method: 'test' | 'estimated' | undefined;
  gate: GateStatus;
  onMove: (rung: number) => void;
  onGate: (() => void) | undefined;
}) {
  const label = trackLabel(track);
  return (
    <figure className="flex flex-col rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
      <ol className="flex w-full flex-col-reverse gap-1" aria-label={`${label}: rung ${rung} of 12`}>
        {LADDER.map((r) => (
          <li
            key={r.id}
            title={`Rung ${r.id} · ${r.jlpt}`}
            className={`h-2.5 rounded-sm ${
              r.id < rung
                ? 'bg-stone-400 dark:bg-stone-500'
                : r.id === rung
                  ? 'bg-hinomaru'
                  : r.id <= ceiling
                    ? 'bg-rose-200 dark:bg-rose-900'
                    : 'bg-stone-100 dark:bg-stone-800'
            }`}
          />
        ))}
      </ol>
      <figcaption className="mt-3 text-center text-sm">
        <span className="block font-medium">{label}</span>
        <span className="text-stone-500">
          Rung {rung}
          {method === 'estimated' ? ' · est.' : ''}
        </span>
      </figcaption>
      <label className="mt-2 text-center text-xs text-stone-500">
        <span className="sr-only">Move {label} to rung</span>
        <select
          value={rung}
          onChange={(e) => onMove(Number(e.target.value))}
          className="rounded border border-stone-200 bg-transparent px-1 py-0.5 dark:border-stone-700"
          title="Move this track lower than placed (never higher)"
        >
          {Array.from({ length: ceiling }, (_, i) => i + 1).map((r) => (
            <option key={r} value={r}>
              Rung {r}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-center text-xs text-stone-500" title={gate.message}>
        {gate.kind === 'ready' ? (
          <button type="button" onClick={onGate} className="rounded bg-hinomaru px-2 py-1 font-medium text-white">
            Take gate test
          </button>
        ) : gate.kind === 'locked' ? (
          `Gate: ${gate.lessonsDone}/${gate.lessonsTotal} lessons`
        ) : gate.kind === 'cooldown' ? (
          `Gate reopens ${new Date(gate.until).toLocaleString()}`
        ) : gate.kind === 'passed' ? (
          'Gate passed'
        ) : (
          'Gate not written yet'
        )}
      </p>
    </figure>
  );
}
