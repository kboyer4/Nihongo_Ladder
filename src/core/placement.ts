/**
 * Adaptive per-track placement (Placement and gates, rules 1-2).
 *
 * The test asks a block of questions at one rung. Score ≥ climbScore passes the rung and
 * climbs; a failed first block steps down until a rung passes or Rung 1 is reached. The
 * track is placed on the first rung Kyle has not passed: that is the rung he studies next.
 * Each block stops early once the outcome can no longer change.
 *
 * Pure state machine: every function returns a new state, so the UI can render any state
 * and tests can drive it directly.
 */
import { tuning } from '../config/tuning';
import type { PlacedTrack, PlacementItem } from '../content/schema';

export const MAX_RUNG = 12;

export interface PlacementOptions {
  climbScore: number;
  blockSize: number;
  startRung: number;
  /** Deterministic shuffling for tests; defaults to Math.random. */
  random?: () => number;
}

export interface Answered {
  itemId: string;
  rung: number;
  correct: boolean;
}

export interface PlacementState {
  track: PlacedTrack;
  options: Omit<PlacementOptions, 'random'>;
  /** Items still unasked, by rung, in the order they will be asked. */
  queue: Record<number, string[]>;
  rung: number;
  /** Answers in the current block. */
  block: Answered[];
  blockSize: number;
  passed: number[];
  failed: number[];
  history: Answered[];
  /** Set when the test is over: the rung the track is placed on. */
  result: number | null;
}

export function defaultOptions(track: PlacedTrack): PlacementOptions {
  return {
    climbScore: tuning.placement.climbScore,
    blockSize: tuning.placement.blockSize,
    startRung: tuning.placement.startRung[track] ?? 1,
  };
}

function shuffle<T>(xs: T[], random: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Correct answers needed to pass a block of `size` questions. */
export function neededToPass(size: number, climbScore: number): number {
  return Math.ceil(size * climbScore - 1e-9);
}

function hasItems(state: PlacementState, rung: number): boolean {
  return (state.queue[rung]?.length ?? 0) > 0;
}

function lowestTestable(state: PlacementState): number {
  const rungs = Object.keys(state.queue).map(Number).filter((r) => hasItems(state, r));
  return rungs.length ? Math.min(...rungs) : 1;
}

function highestTestable(state: PlacementState): number {
  const rungs = Object.keys(state.queue).map(Number).filter((r) => hasItems(state, r));
  return rungs.length ? Math.max(...rungs) : 0;
}

function enterRung(state: PlacementState, rung: number): PlacementState {
  const available = state.queue[rung]?.length ?? 0;
  return { ...state, rung, block: [], blockSize: Math.min(state.options.blockSize, available) };
}

export function startPlacement(track: PlacedTrack, items: readonly PlacementItem[], options: PlacementOptions = defaultOptions(track)): PlacementState {
  const random = options.random ?? Math.random;
  const queue: Record<number, string[]> = {};
  for (const it of items) (queue[it.rung] ??= []).push(it.id);
  for (const r of Object.keys(queue)) queue[Number(r)] = shuffle(queue[Number(r)]!, random);
  const { random: _r, ...rest } = options;
  let state: PlacementState = {
    track,
    options: rest,
    queue,
    rung: 1,
    block: [],
    blockSize: 0,
    passed: [],
    failed: [],
    history: [],
    result: null,
  };
  if (items.length === 0) return { ...state, result: 1 };
  // Start on the configured rung, moved into the range the bank can actually test.
  let start = Math.max(lowestTestable(state), Math.min(options.startRung, highestTestable(state)));
  while (!hasItems(state, start) && start > 1) start -= 1;
  // Rungs below the start with nothing to test (e.g. grammar on Rung 1) count as passed.
  for (let r = 1; r < start; r++) if (!hasItems(state, r)) state.passed.push(r);
  state = enterRung(state, start);
  return state;
}

/** The next item to ask, or null when placement is finished. */
export function nextItemId(state: PlacementState): string | null {
  if (state.result !== null) return null;
  return state.queue[state.rung]?.[0] ?? null;
}

type BlockOutcome = 'pass' | 'fail' | 'open';

export function blockOutcome(state: PlacementState): BlockOutcome {
  const correct = state.block.filter((a) => a.correct).length;
  const asked = state.block.length;
  const needed = neededToPass(state.blockSize, state.options.climbScore);
  if (correct >= needed) return 'pass';
  if (correct + (state.blockSize - asked) < needed) return 'fail';
  return 'open';
}

export function answerPlacement(state: PlacementState, itemId: string, correct: boolean): PlacementState {
  if (state.result !== null) throw new Error('placement is already finished');
  const queue = state.queue[state.rung] ?? [];
  if (queue[0] !== itemId) throw new Error(`expected an answer to ${queue[0]}, got ${itemId}`);
  const a: Answered = { itemId, rung: state.rung, correct };
  let next: PlacementState = {
    ...state,
    queue: { ...state.queue, [state.rung]: queue.slice(1) },
    block: [...state.block, a],
    history: [...state.history, a],
  };
  const outcome = blockOutcome(next);
  if (outcome === 'open') return next;

  const r = next.rung;
  if (outcome === 'pass') {
    next = { ...next, passed: [...next.passed, r] };
    // Passed a rung after failing the one above: placed on that failed rung.
    if (next.failed.includes(r + 1)) return { ...next, result: r + 1 };
    // Climb past rungs with nothing to test only if a later rung can be tested.
    let up = r + 1;
    while (up <= MAX_RUNG && !hasItems(next, up) && up < highestTestable(next)) {
      next.passed.push(up);
      up += 1;
    }
    if (up > MAX_RUNG || !hasItems(next, up)) return { ...next, result: Math.min(up, MAX_RUNG) };
    return enterRung(next, up);
  }

  next = { ...next, failed: [...next.failed, r] };
  // Failed after climbing (the rung below passed), or nowhere lower to go: placed here.
  if (next.passed.includes(r - 1) || r <= 1) return { ...next, result: r };
  let down = r - 1;
  while (down > 1 && !hasItems(next, down)) down -= 1;
  if (!hasItems(next, down)) return { ...next, result: down };
  return enterRung(next, down);
}

export interface PlacementSummary {
  track: PlacedTrack;
  rung: number;
  asked: number;
  correct: number;
  passed: number[];
  failed: number[];
}

export function summarise(state: PlacementState): PlacementSummary {
  if (state.result === null) throw new Error('placement not finished');
  return {
    track: state.track,
    rung: state.result,
    asked: state.history.length,
    correct: state.history.filter((a) => a.correct).length,
    passed: [...state.passed].sort((a, b) => a - b),
    failed: [...state.failed].sort((a, b) => a - b),
  };
}

// ---------------------------------------------------------------------------
// Tracks without their own bank yet are estimated from tested tracks.
// ---------------------------------------------------------------------------

/** Which tested tracks each untested track is estimated from (the lowest of them). */
export const DERIVED_FROM: Partial<Record<PlacedTrack, PlacedTrack[]>> = {
  listening: ['grammar', 'vocabulary'],
  speaking: ['grammar', 'vocabulary'],
  reading: ['kanji', 'grammar'],
  writing: ['kanji', 'grammar'],
};

export function derivedRung(track: PlacedTrack, tested: Partial<Record<PlacedTrack, number>>): number | null {
  const from = DERIVED_FROM[track];
  if (!from) return null;
  const values = from.map((t) => tested[t]);
  if (values.some((v) => v === undefined)) return null;
  return Math.min(...(values as number[]));
}

// ---------------------------------------------------------------------------
// Moving a track (rule 2: lower than placed, never higher)
// ---------------------------------------------------------------------------

export function canMoveTrackTo(requested: number, ceiling: number): { ok: true } | { ok: false; reason: string } {
  if (!Number.isInteger(requested) || requested < 1) return { ok: false, reason: 'Rungs start at 1.' };
  if (requested > ceiling) {
    return { ok: false, reason: `This track can go up to Rung ${ceiling}. Climb higher by passing its gate test.` };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Saving results
// ---------------------------------------------------------------------------

export interface PlacementResult {
  track: PlacedTrack;
  rung: number;
  method: 'test' | 'estimated';
  asked: number;
  correct: number;
}

export interface TrackState {
  trackRungs: Record<string, number>;
  trackCeilings: Record<string, number>;
  placement: Record<string, { rung: number; method: 'test' | 'estimated'; asked: number; correct: number; at: number }>;
}

/**
 * Apply placement results. The track moves to the placed rung; its ceiling never drops,
 * so climbs already earned through gates are kept if Kyle places again.
 */
export function applyPlacement(current: TrackState, results: readonly PlacementResult[], now: number): TrackState {
  const next: TrackState = {
    trackRungs: { ...current.trackRungs },
    trackCeilings: { ...current.trackCeilings },
    placement: { ...current.placement },
  };
  for (const r of results) {
    next.trackRungs[r.track] = r.rung;
    next.trackCeilings[r.track] = Math.max(current.trackCeilings[r.track] ?? 1, r.rung);
    next.placement[r.track] = { rung: r.rung, method: r.method, asked: r.asked, correct: r.correct, at: now };
  }
  return next;
}

/** Estimates for untested tracks, from the tracks that were tested (including earlier sessions). */
export function estimateUntested(placement: TrackState['placement']): PlacementResult[] {
  const tested: Partial<Record<PlacedTrack, number>> = {};
  for (const [t, p] of Object.entries(placement)) if (p.method === 'test') tested[t as PlacedTrack] = p.rung;
  const out: PlacementResult[] = [];
  for (const track of Object.keys(DERIVED_FROM) as PlacedTrack[]) {
    if (placement[track]?.method === 'test') continue;
    const rung = derivedRung(track, tested);
    if (rung !== null) out.push({ track, rung, method: 'estimated', asked: 0, correct: 0 });
  }
  return out;
}
