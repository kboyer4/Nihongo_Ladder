/**
 * Weekly summary (Session builder rule 8): reviews done, retention, words and kanji known,
 * time studied and progress to the next gate. Streaks are shown but never punish
 * (Learning rule 6): a missed day only ends the count, it never takes anything away.
 */
import { State } from 'ts-fsrs';
import { PLACED_TRACKS, type PlacedTrack } from '../content/schema';
import { cardIdsForTrackRung, itemKind, type ContentIndex } from './cards';
import { reviewShare } from './gates';
import type { CardRow, ReviewLogRow } from './scheduler';
import { studyDayNumber } from './session';

const DAY_MS = 86_400_000;

export interface StudySessionRow {
  startedAt: number;
  activeMs: number;
}

export interface WeeklySummary {
  from: number;
  to: number;
  reviewsDone: number;
  /** Share of reviews of mature cards (already in review state) answered right; null if none. */
  retention: number | null;
  wordsKnown: number;
  kanjiKnown: number;
  /** Items added to reviews this week. */
  newItemsLearned: number;
  minutesStudied: number;
  daysStudied: number;
  /** Consecutive study days up to today (or yesterday, if today is not done yet). */
  streak: number;
  toughItems: number;
  /** Share of the rung's cards in long-term review; null while the rung has no lessons for the track. */
  gateProgress: { track: PlacedTrack; rung: number; reviewShare: number | null }[];
}

/** An item counts as known once every one of its cards is in long-term review. */
export function knownItems(cards: readonly CardRow[], kind: 'word' | 'kanji'): number {
  const byItem = new Map<string, boolean>();
  for (const c of cards) {
    if (itemKind(c.itemId) !== kind) continue;
    byItem.set(c.itemId, (byItem.get(c.itemId) ?? true) && c.state === State.Review && !c.leech);
  }
  return [...byItem.values()].filter(Boolean).length;
}

export function streakDays(studyDays: ReadonlySet<number>, today: number): number {
  let day = studyDays.has(today) ? today : today - 1;
  let n = 0;
  while (studyDays.has(day)) {
    n += 1;
    day -= 1;
  }
  return n;
}

export function weeklySummary(args: {
  now: number;
  logs: readonly ReviewLogRow[];
  cards: readonly CardRow[];
  sessions: readonly StudySessionRow[];
  index: ContentIndex;
  trackRungs: Record<PlacedTrack, number>;
}): WeeklySummary {
  const { now, logs, cards, sessions, index, trackRungs } = args;
  const from = now - 7 * DAY_MS;
  const week = logs.filter((l) => l.reviewedAt > from && l.reviewedAt <= now);
  const mature = week.filter((l) => l.stateBefore === State.Review);
  const firstSeen = new Map<string, number>();
  for (const l of logs) {
    if (l.stateBefore !== State.New) continue;
    const item = l.cardId.slice(0, l.cardId.indexOf(':'));
    firstSeen.set(item, Math.min(firstSeen.get(item) ?? Infinity, l.reviewedAt));
  }
  const days = new Set([...logs.map((l) => l.reviewedAt), ...sessions.filter((s) => s.activeMs > 0).map((s) => s.startedAt)].map(studyDayNumber));
  const today = studyDayNumber(now);
  const cardStates = new Map(cards.map((c) => [c.id, c.state]));
  return {
    from,
    to: now,
    reviewsDone: week.length,
    retention: mature.length ? mature.filter((l) => l.rating > 1).length / mature.length : null,
    wordsKnown: knownItems(cards, 'word'),
    kanjiKnown: knownItems(cards, 'kanji'),
    newItemsLearned: [...firstSeen.values()].filter((t) => t > from && t <= now).length,
    minutesStudied: Math.round(sessions.filter((s) => s.startedAt > from && s.startedAt <= now).reduce((a, s) => a + s.activeMs, 0) / 60_000),
    daysStudied: [...days].filter((d) => d > today - 7 && d <= today).length,
    streak: streakDays(days, today),
    toughItems: new Set(cards.filter((c) => c.leech).map((c) => c.itemId)).size,
    gateProgress: PLACED_TRACKS.map((track) => ({
      track,
      rung: trackRungs[track],
      reviewShare: cardIdsForTrackRung(index, track, trackRungs[track]).length ? reviewShare(index, track, trackRungs[track], cardStates) : null,
    })),
  };
}
