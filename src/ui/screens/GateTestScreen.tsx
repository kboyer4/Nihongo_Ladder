import { useMemo, useState } from 'react';
import { LADDER } from '../../config/ladder';
import type { Exercise, PlacedTrack } from '../../content/schema';
import { applyGateResult, cefrBand, scoreTest, type GateScore } from '../../core/gates';
import { ChoiceQuestion } from '../components/ChoiceQuestion';
import type { Actions, AppData } from '../lib/appData';
import { trackLabel } from '../lib/labels';

/**
 * Runs a gate test from a content pack. Multiple-choice exercises use answers[0] plus
 * distractors; other exercise types arrive with their own input screens (Milestone 3+).
 */
export function GateTestScreen({
  data,
  actions,
  track,
  testId,
  onDone,
}: {
  data: AppData;
  actions: Actions;
  track: PlacedTrack;
  testId: string;
  onDone: () => void;
}) {
  const pack = data.content.packs.find((p) => p.tests.some((t) => t.id === testId))!;
  const test = pack.tests.find((t) => t.id === testId)!;
  const exercises = useMemo(() => new Map(pack.exercises.map((e) => [e.id, e])), [pack]);
  const queue = useMemo(() => test.sections.flatMap((s) => s.exerciseIds.map((id) => ({ section: s.title, ex: exercises.get(id)! }))), [test, exercises]);
  const [pos, setPos] = useState(0);
  const [correct, setCorrect] = useState(new Map<string, boolean>());
  const [result, setResult] = useState<GateScore | null>(null);

  const rung = LADDER[pack.rung.id - 1]!;

  const finish = async (answers: Map<string, boolean>) => {
    const score = scoreTest(test, exercises, answers);
    setResult(score);
    const now = Date.now();
    const p = data.profile;
    const outcome = applyGateResult(data.tracks[track].rung, data.tracks[track].ceiling, score, now);
    await actions.recordAttempt(
      { testId, track, scoresBySkill: score.bySkill, cefrBand: cefrBand(rung, score.overall, score.passed), passed: score.passed, takenAt: now },
      score.passed
        ? { trackRungs: { ...p.trackRungs, [track]: outcome.newRung }, trackCeilings: { ...p.trackCeilings, [track]: outcome.newCeiling } }
        : undefined,
    );
  };

  if (result) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-semibold">
          {trackLabel(track)} gate, Rung {pack.rung.id}: {result.passed ? 'passed' : 'not yet'}
        </h1>
        <p>
          Score {Math.round(result.overall * 100)}% · CEFR {cefrBand(rung, result.overall, result.passed)}
        </p>
        <ul className="text-sm">
          {Object.entries(result.bySkill).map(([skill, s]) => (
            <li key={skill}>
              {skill === 'japan' ? 'Japan knowledge' : trackLabel(skill)}: {Math.round(s * 100)}%
            </li>
          ))}
        </ul>
        {!result.passed && (
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {result.missedItemIds.length} items from this test are lined up for review. The gate opens again in 48 hours. Nothing you have
            learned is lost.
          </p>
        )}
        <button type="button" onClick={onDone} className="rounded-md bg-stone-900 px-4 py-2 text-sm text-white dark:bg-stone-100 dark:text-stone-900">
          Back to ladders
        </button>
      </div>
    );
  }

  const current = queue[pos]!;
  const ex: Exercise = current.ex;
  return (
    <div className="mx-auto max-w-2xl">
      <p className="mb-4 text-sm text-stone-500">
        {trackLabel(track)} gate · {current.section} · {pos + 1} of {queue.length}
      </p>
      <ChoiceQuestion
        questionKey={ex.id}
        prompt={ex.prompt}
        choices={[ex.answers[0]!, ...ex.distractors]}
        answer={0}
        explanation={ex.explanation}
        onDone={(ok) => {
          const next = new Map(correct).set(ex.id, ok);
          setCorrect(next);
          if (pos + 1 < queue.length) setPos(pos + 1);
          else void finish(next);
        }}
      />
    </div>
  );
}
