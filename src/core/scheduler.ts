/**
 * One FSRS scheduler for every reviewable item (ts-fsrs, desired retention from tuning).
 * Card rows mirror the `cards` table; review log rows mirror `review_log`.
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type FSRS, type Grade } from 'ts-fsrs';
import { tuning } from '../config/tuning';

export { Rating, State };
export type { Grade };

export interface CardRow {
  id: string;
  itemId: string;
  cardType: string;
  due: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview: number | null;
  origin: 'taught' | 'verify';
  suspended: boolean;
  leech: boolean;
}

export interface ReviewLogRow {
  cardId: string;
  rating: Grade;
  answer: string | null;
  correct: boolean;
  elapsedMs: number;
  stateBefore: number;
  dueBefore: number;
  stabilityBefore: number;
  difficultyBefore: number;
  reviewedAt: number;
}

export function makeScheduler(opts: { fuzz?: boolean } = {}): FSRS {
  return fsrs(
    generatorParameters({
      request_retention: tuning.scheduler.desiredRetention,
      maximum_interval: tuning.scheduler.maximumIntervalDays,
      enable_fuzz: opts.fuzz ?? tuning.scheduler.fuzz,
      enable_short_term: true,
    }),
  );
}

const defaultScheduler = makeScheduler();

function toFsrs(row: CardRow): Card {
  return {
    due: new Date(row.due),
    stability: row.stability,
    difficulty: row.difficulty,
    elapsed_days: row.elapsedDays,
    scheduled_days: row.scheduledDays,
    learning_steps: row.learningSteps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state as State,
    ...(row.lastReview !== null ? { last_review: new Date(row.lastReview) } : {}),
  };
}

function fromFsrs(row: CardRow, c: Card): CardRow {
  return {
    ...row,
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: c.elapsed_days,
    scheduledDays: c.scheduled_days,
    learningSteps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    lastReview: c.last_review ? c.last_review.getTime() : null,
  };
}

/** A brand-new card for an item that has just been taught (due now). */
export function newCard(itemId: string, cardType: string, now: number): CardRow {
  const empty = createEmptyCard(new Date(now));
  return fromFsrs(
    {
      id: `${itemId}:${cardType}`,
      itemId,
      cardType,
      due: now,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      learningSteps: 0,
      reps: 0,
      lapses: 0,
      state: State.New,
      lastReview: null,
      origin: 'taught',
      suspended: false,
      leech: false,
    },
    empty,
  );
}

/** True when this lapse count should (re)flag the card as a leech. */
export function isLeechLapse(lapses: number): boolean {
  const { leechLapseThreshold: first, leechRepeatEvery: every } = tuning.scheduler;
  return lapses >= first && (lapses - first) % every === 0;
}

export interface ReviewOutcome {
  card: CardRow;
  log: ReviewLogRow;
  /** The card just became a leech and moves to the tough items deck. */
  becameLeech: boolean;
  /** A verify card was failed: it is now a normal card and its lesson should be linked. */
  verifyFailed: boolean;
}

export function reviewCard(
  row: CardRow,
  rating: Grade,
  now: number,
  answer: { text: string | null; correct: boolean; elapsedMs: number },
  scheduler: FSRS = defaultScheduler,
): ReviewOutcome {
  const result = scheduler.next(toFsrs(row), new Date(now), rating);
  const next = fromFsrs(row, result.card);
  const lapsed = next.lapses > row.lapses;
  const becameLeech = lapsed && isLeechLapse(next.lapses);
  const verifyFailed = row.origin === 'verify' && rating === Rating.Again;
  const card: CardRow = {
    ...next,
    origin: verifyFailed ? 'taught' : row.origin,
    leech: row.leech || becameLeech,
  };
  return {
    card,
    becameLeech,
    verifyFailed,
    log: {
      cardId: row.id,
      rating,
      answer: answer.text,
      correct: answer.correct,
      elapsedMs: Math.max(0, Math.round(answer.elapsedMs)),
      stateBefore: row.state,
      dueBefore: row.due,
      stabilityBefore: row.stability,
      difficultyBefore: row.difficulty,
      reviewedAt: now,
    },
  };
}

/** Probability of recall right now (1 for cards never reviewed, which are not yet due). */
export function retrievability(row: CardRow, now: number, scheduler: FSRS = defaultScheduler): number {
  if (row.state === State.New) return 0;
  return scheduler.get_retrievability(toFsrs(row), new Date(now), false);
}

/**
 * Automatic rating from correctness and response time (Session builder rule 6). Typed
 * answers get extra time per character. Kyle can override the result.
 */
export function autoRating(a: { correct: boolean; elapsedMs: number; retried?: boolean; typedChars?: number }): Grade {
  if (!a.correct) return Rating.Again;
  if (a.retried) return Rating.Hard;
  const extra = (a.typedChars ?? 0) * tuning.answers.typingMsPerChar;
  if (a.elapsedMs > tuning.answers.hardOverMs + extra) return Rating.Hard;
  if (a.elapsedMs < tuning.answers.easyUnderMs + extra) return Rating.Easy;
  return Rating.Good;
}

export const RATING_LABELS: Record<Grade, string> = {
  [Rating.Again]: 'Again',
  [Rating.Hard]: 'Hard',
  [Rating.Good]: 'Good',
  [Rating.Easy]: 'Easy',
};
