/**
 * Gate tests (Placement and gates, rules 5-7) and CEFR bands.
 */
import { State } from 'ts-fsrs';
import { LADDER, type RungInfo } from '../config/ladder';
import { tuning } from '../config/tuning';
import { CEFR_LEVELS, PLACED_TRACKS, type CefrLevel, type Exercise, type PlacedTrack, type SkillTrack, type Test } from '../content/schema';
import { cardIdsForTrackRung, trackRungKey, type ContentIndex } from './cards';

const HOUR_MS = 3_600_000;

export interface TestAttempt {
  testId: string;
  track: string | null;
  scoresBySkill: Record<string, number>;
  cefrBand: string | null;
  passed: boolean;
  takenAt: number;
}

export type GateStatus =
  | { kind: 'no-test'; message: string }
  | { kind: 'locked'; lessonsDone: number; lessonsTotal: number; reviewShare: number; message: string }
  | { kind: 'cooldown'; until: number; message: string }
  | { kind: 'ready'; testId: string; message: string }
  | { kind: 'passed'; message: string };

export interface GateInputs {
  index: ContentIndex;
  track: PlacedTrack;
  rung: number;
  completedLessonIds: ReadonlySet<string>;
  /** FSRS state of each existing card, by card id. */
  cardStates: ReadonlyMap<string, number>;
  attempts: readonly TestAttempt[];
  now: number;
}

export function gateTestId(index: ContentIndex, track: SkillTrack, rung: number): string | null {
  const pack = index.packs.find((p) => p.rung.id === rung);
  return pack?.rung.gateTestIds[track] ?? null;
}

/** Share of a track-rung's cards that have reached FSRS "review" state (missing cards count as not). */
export function reviewShare(index: ContentIndex, track: PlacedTrack, rung: number, cardStates: ReadonlyMap<string, number>): number {
  const ids = cardIdsForTrackRung(index, track, rung);
  if (ids.length === 0) return 1;
  const inReview = ids.filter((id) => cardStates.get(id) === State.Review).length;
  return inReview / ids.length;
}

export function gateStatus(g: GateInputs): GateStatus {
  const testId = gateTestId(g.index, g.track, g.rung);
  if (!testId) return { kind: 'no-test', message: `The Rung ${g.rung} gate for this track arrives with its content.` };

  const mine = g.attempts.filter((a) => a.testId === testId).sort((a, b) => b.takenAt - a.takenAt);
  if (mine.some((a) => a.passed)) return { kind: 'passed', message: 'Gate passed.' };

  const lessons = g.index.lessonsByTrackRung.get(trackRungKey(g.track, g.rung)) ?? [];
  const lessonsDone = lessons.filter((l) => g.completedLessonIds.has(l)).length;
  const share = reviewShare(g.index, g.track, g.rung, g.cardStates);
  const need = tuning.gates.unlockReviewShare;
  if (lessonsDone < lessons.length || share < need) {
    const parts: string[] = [];
    if (lessonsDone < lessons.length) parts.push(`finish ${lessons.length - lessonsDone} more lesson${lessons.length - lessonsDone === 1 ? '' : 's'}`);
    if (share < need) parts.push(`get ${Math.round(need * 100)}% of its items into long-term review (now ${Math.floor(share * 100)}%)`);
    return { kind: 'locked', lessonsDone, lessonsTotal: lessons.length, reviewShare: share, message: `To unlock the gate, ${parts.join(' and ')}.` };
  }

  const lastFail = mine.find((a) => !a.passed);
  if (lastFail) {
    const until = lastFail.takenAt + tuning.gates.failCooldownHours * HOUR_MS;
    if (g.now < until) return { kind: 'cooldown', until, message: 'Review the targeted set first; the gate opens again after the cooldown.' };
  }
  return { kind: 'ready', testId, message: 'The gate test is ready.' };
}

export interface GateScore {
  bySkill: Record<string, number>;
  overall: number;
  passed: boolean;
  /** Item ids from wrong answers: the targeted review set after a failed gate. */
  missedItemIds: string[];
}

/** Score a gate (or mock) test: per-skill share correct, overall share correct, pass rules. */
export function scoreTest(test: Test, exercises: ReadonlyMap<string, Exercise>, correct: ReadonlyMap<string, boolean>): GateScore {
  const bySkill: Record<string, { right: number; total: number }> = {};
  const sectionScores: number[] = [];
  const missed = new Set<string>();
  let right = 0;
  let total = 0;
  for (const section of test.sections) {
    let sRight = 0;
    for (const exId of section.exerciseIds) {
      const ok = correct.get(exId) === true;
      if (ok) sRight += 1;
      else for (const item of exercises.get(exId)?.itemIds ?? []) missed.add(item);
    }
    const skill = (bySkill[section.skill] ??= { right: 0, total: 0 });
    skill.right += sRight;
    skill.total += section.exerciseIds.length;
    sectionScores.push(sRight / section.exerciseIds.length);
    right += sRight;
    total += section.exerciseIds.length;
  }
  const overall = total ? right / total : 0;
  const passMark = test.passRules.passMark ?? tuning.gates.passMark;
  const sectionMin = test.passRules.perSectionMin ?? 0;
  const passed = overall >= passMark && sectionScores.every((s) => s >= sectionMin);
  const skills = Object.fromEntries(Object.entries(bySkill).map(([k, v]) => [k, v.total ? v.right / v.total : 0]));
  return { bySkill: skills, overall, passed, missedItemIds: [...missed] };
}

/** The level below a CEFR level (pre-A1 stays pre-A1). */
export function cefrBelow(level: CefrLevel): CefrLevel {
  const i = CEFR_LEVELS.indexOf(level);
  return CEFR_LEVELS[Math.max(0, i - 1)]!;
}

/**
 * CEFR band shown on a gate result, the way a CEFR assessment reports a level:
 * passed → the rung's upper level; a near miss → its lower level; otherwise the level below.
 */
export function cefrBand(rung: RungInfo, score: number, passed: boolean): CefrLevel {
  if (passed) return rung.cefr.to;
  if (score >= tuning.gates.partialBandScore) return rung.cefr.from === rung.cefr.to ? cefrBelow(rung.cefr.from) : rung.cefr.from;
  return cefrBelow(rung.cefr.from);
}

/** CEFR level a track has demonstrated: the upper level of the highest rung below its current one. */
export function demonstratedCefr(trackRung: number): CefrLevel {
  if (trackRung <= 1) return 'pre-A1';
  return LADDER[trackRung - 2]!.cefr.to;
}

export interface GateOutcome {
  newRung: number;
  newCeiling: number;
  cooldownUntil: number | null;
  reviewSet: string[];
}

export function applyGateResult(rung: number, ceiling: number, score: GateScore, now: number): GateOutcome {
  if (score.passed) {
    const newRung = Math.min(rung + 1, 12);
    return { newRung, newCeiling: Math.max(ceiling, newRung), cooldownUntil: null, reviewSet: [] };
  }
  return { newRung: rung, newCeiling: ceiling, cooldownUntil: now + tuning.gates.failCooldownHours * HOUR_MS, reviewSet: score.missedItemIds };
}

/** JLPT mock exams: offered once every track has passed the rung that ends each level. */
export const MOCK_EXAM_RUNGS: readonly { rung: number; level: string }[] = [
  { rung: 3, level: 'N5' },
  { rung: 5, level: 'N4' },
  { rung: 7, level: 'N3' },
  { rung: 9, level: 'N2' },
  { rung: 11, level: 'N1' },
];

export function mockExamsOffered(trackRungs: Record<PlacedTrack, number>): string[] {
  const lowest = Math.min(...PLACED_TRACKS.map((t) => trackRungs[t]));
  return MOCK_EXAM_RUNGS.filter((m) => lowest > m.rung).map((m) => m.level);
}
