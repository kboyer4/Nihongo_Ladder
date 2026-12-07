/**
 * The daily session builder (Spaced repetition and the daily session).
 *
 * Filled in order: due reviews, new lesson items, the skill drill, the Japan Notes card, then
 * the optional tutor chat. Reviews always come first (Learning rule 1). If more than
 * `reviewBacklogLimit` reviews are due, new items are skipped that day and the plan says why.
 * Item types are interleaved and the same item never appears twice in a row.
 */
import { newItemCaps, tuning, type SessionLengthMinutes } from '../config/tuning';
import type { Lesson, PlacedTrack, SkillTrack } from '../content/schema';
import { itemKind, trackRungKey, type ContentIndex } from './cards';
import { retrievability, type CardRow } from './scheduler';

const DAY_MS = 86_400_000;

export type DrillKind = (typeof tuning.session.drillRotation)[number];
export type NewItemKind = 'kana' | 'kanji' | 'word' | 'grammar';

/** Start of the study day containing `now` (local time; the day turns at dayStartsAtHour). */
export function studyDayStart(now: number): number {
  const d = new Date(now);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), tuning.session.dayStartsAtHour);
  if (start.getTime() > now) start.setDate(start.getDate() - 1);
  return start.getTime();
}

/** Days since 1970 for the study day containing `now` (drives the daily drill rotation). */
export function studyDayNumber(now: number): number {
  const s = new Date(studyDayStart(now));
  return Math.round(Date.UTC(s.getFullYear(), s.getMonth(), s.getDate()) / DAY_MS);
}

export function studyDayEnd(now: number): number {
  const s = new Date(studyDayStart(now));
  s.setDate(s.getDate() + 1);
  return s.getTime();
}

export interface SessionInput {
  now: number;
  minutes: SessionLengthMinutes;
  /** Every card (the builder filters due, leech and suspended cards itself). */
  cards: readonly CardRow[];
  index: ContentIndex;
  trackRungs: Record<PlacedTrack, number>;
  /** New items already taught today, by kind, so a second session the same day keeps to the caps. */
  taughtToday?: Partial<Record<NewItemKind, number>>;
}

export interface NewLessonPart {
  lessonId: string;
  track: SkillTrack;
  itemIds: string[];
}

export interface SessionPlan {
  /** Due review cards in the order they will be shown. */
  reviews: string[];
  dueCount: number;
  /** Due reviews that did not fit in today's time; they stay due. */
  deferredReviews: number;
  newItems: NewLessonPart[];
  /** Why new items are paused today, or null. */
  newPaused: string | null;
  drill: { kind: DrillKind; minutes: number } | null;
  noteId: string | null;
  /** The tutor chat is always offered last and never required. */
  tutor: true;
  minutes: { reviews: number; newItems: number; drill: number; note: number; total: number };
  /** Parts dropped because the session ran out of time. */
  outOfTime: string[];
}

const NEW_ITEM_TRACKS: { track: SkillTrack; rungOf: (r: Record<PlacedTrack, number>) => number }[] = [
  { track: 'kana', rungOf: () => 1 },
  { track: 'kanji', rungOf: (r) => r.kanji },
  { track: 'vocabulary', rungOf: (r) => r.vocabulary },
  { track: 'grammar', rungOf: (r) => r.grammar },
];

function newKind(itemId: string): NewItemKind | null {
  const k = itemKind(itemId);
  return k === 'kana' || k === 'kanji' || k === 'word' || k === 'grammar' ? k : null;
}

/** Cards due for review today: not suspended, not in the tough items deck. */
export function dueCards(cards: readonly CardRow[], now: number): CardRow[] {
  const end = studyDayEnd(now);
  // New-state cards were taught but not yet answered (a session ended early): they are due too.
  return cards.filter((c) => !c.suspended && !c.leech && c.due < end);
}

/**
 * Order reviews: most at-risk first (lowest recall probability), then interleave so item
 * kinds alternate where possible and no item appears twice in a row.
 */
export function interleave(cards: readonly CardRow[], now: number): string[] {
  const queue = [...cards]
    .map((c) => ({ c, r: retrievability(c, now) }))
    .sort((a, b) => a.r - b.r || a.c.due - b.c.due || a.c.id.localeCompare(b.c.id))
    .map((x) => x.c);
  const out: string[] = [];
  let prevItem: string | null = null;
  let prevKind: string | null = null;
  while (queue.length > 0) {
    let pick = queue.findIndex((c) => c.itemId !== prevItem && itemKind(c.itemId) !== prevKind);
    if (pick < 0) pick = queue.findIndex((c) => c.itemId !== prevItem);
    if (pick < 0) pick = 0;
    const [c] = queue.splice(pick, 1);
    out.push(c!.id);
    prevItem = c!.itemId;
    prevKind = itemKind(c!.itemId);
  }
  return out;
}

function lessonsById(index: ContentIndex): Map<string, Lesson> {
  const m = new Map<string, Lesson>();
  for (const p of index.packs) for (const l of p.lessons) m.set(l.id, l);
  return m;
}

/** Items that have no cards yet, taken in lesson order up to the per-kind caps. */
export function pickNewItems(
  index: ContentIndex,
  trackRungs: Record<PlacedTrack, number>,
  cardedItems: ReadonlySet<string>,
  caps: Record<NewItemKind, number>,
): NewLessonPart[] {
  const left = { ...caps };
  const lessons = lessonsById(index);
  const chosen = new Set<string>();
  const parts: NewLessonPart[] = [];
  for (const { track, rungOf } of NEW_ITEM_TRACKS) {
    const top = rungOf(trackRungs);
    for (let rung = 1; rung <= top; rung++) {
      for (const lessonId of index.lessonsByTrackRung.get(trackRungKey(track, rung)) ?? []) {
        const lesson = lessons.get(lessonId);
        if (!lesson) continue;
        const take: string[] = [];
        for (const id of lesson.itemIds) {
          const kind = newKind(id);
          if (!kind || cardedItems.has(id) || chosen.has(id) || left[kind] <= 0) continue;
          take.push(id);
          chosen.add(id);
          left[kind] -= 1;
        }
        if (take.length > 0) parts.push({ lessonId, track, itemIds: take });
      }
    }
  }
  return parts;
}

/** The next unread Japan Notes card at or below the reading track's rung. */
export function nextNote(index: ContentIndex, readingRung: number, cardedItems: ReadonlySet<string>): string | null {
  const notes = [...index.notes.values()]
    .filter((n) => n.rungId <= readingRung && !cardedItems.has(n.id))
    .sort((a, b) => a.rungId - b.rungId || a.id.localeCompare(b.id));
  return notes[0]?.id ?? null;
}

/** Which new items give way first when time is short. */
const TRIM_ORDER: NewItemKind[] = ['kana', 'word', 'kanji', 'grammar'];

const secondsFor = (itemId: string): number => tuning.session.secondsPerNewItem[newKind(itemId) ?? 'word'] ?? 60;

export function buildSession(input: SessionInput): SessionPlan {
  const { now, minutes, index, trackRungs } = input;
  let budget = minutes * 60;
  const outOfTime: string[] = [];

  // 1. Due reviews, most at-risk first; whatever does not fit stays due.
  const due = dueCards(input.cards, now);
  const fit = Math.min(due.length, Math.floor(budget / tuning.session.secondsPerReview));
  const ordered = [...due].sort((a, b) => retrievability(a, now) - retrievability(b, now) || a.due - b.due);
  const reviews = interleave(ordered.slice(0, fit), now);
  const reviewSeconds = reviews.length * tuning.session.secondsPerReview;
  budget -= reviewSeconds;
  if (fit < due.length) outOfTime.push(`${due.length - fit} due reviews (they stay due for next time)`);

  // The drill and the Japan note are short and part of every day, so once reviews are placed
  // their time is held back before new items take the rest (see DECISIONS.md, D-017).
  const cardedItems = new Set(input.cards.map((c) => c.itemId));
  const backlog = due.length > tuning.session.reviewBacklogLimit;
  const rotation = tuning.session.drillRotation;
  const drillMinutes = tuning.session.drillMinutes[minutes] ?? 6;
  let drill: SessionPlan['drill'] = null;
  if (budget >= drillMinutes * 60) {
    drill = { kind: rotation[studyDayNumber(now) % rotation.length]!, minutes: drillMinutes };
    budget -= drillMinutes * 60;
  } else {
    outOfTime.push('the skill drill');
  }
  // The Japan note adds review questions, so it pauses with new items.
  let noteId: string | null = null;
  const noteCandidate = backlog ? null : nextNote(index, trackRungs.reading, cardedItems);
  if (noteCandidate) {
    if (budget >= tuning.session.noteMinutes * 60) {
      noteId = noteCandidate;
      budget -= tuning.session.noteMinutes * 60;
    } else {
      outOfTime.push('the Japan Notes card');
    }
  }

  // 2. New items, unless the backlog is too big.
  let newItems: NewLessonPart[] = [];
  let newPaused: string | null = null;
  let newSeconds = 0;
  if (backlog) {
    newPaused =
      `${due.length} reviews are due, more than ${tuning.session.reviewBacklogLimit}, so new lessons are paused today. ` +
      'Clearing reviews first keeps what you already know from slipping. Nothing is lost; new lessons return once the backlog is down.';
  } else {
    const base = newItemCaps(minutes);
    const today = input.taughtToday ?? {};
    const caps: Record<NewItemKind, number> = {
      kana: Math.max(0, base.kana - (today.kana ?? 0)),
      kanji: Math.max(0, base.kanji - (today.kanji ?? 0)),
      word: Math.max(0, base.words - (today.word ?? 0)),
      grammar: Math.max(0, base.grammar - (today.grammar ?? 0)),
    };
    newItems = pickNewItems(index, trackRungs, cardedItems, caps);
    // Over time: drop items one at a time, kana first and grammar last, from the end of each kind.
    newSeconds = newItems.flatMap((p) => p.itemIds).reduce((s, id) => s + secondsFor(id), 0);
    let dropped = 0;
    for (const kind of TRIM_ORDER) {
      for (let p = newItems.length - 1; p >= 0 && newSeconds > budget; p--) {
        const part = newItems[p]!;
        for (let i = part.itemIds.length - 1; i >= 0 && newSeconds > budget; i--) {
          if (newKind(part.itemIds[i]!) !== kind) continue;
          newSeconds -= secondsFor(part.itemIds[i]!);
          part.itemIds.splice(i, 1);
          dropped += 1;
        }
      }
    }
    newItems = newItems.filter((p) => p.itemIds.length > 0);
    if (dropped > 0) outOfTime.push(`${dropped} new item${dropped === 1 ? '' : 's'} (they come next time)`);
    budget -= newSeconds;
  }

  const m = (s: number) => Math.round((s / 60) * 10) / 10;
  const drillSec = drill ? drill.minutes * 60 : 0;
  const noteSec = noteId ? tuning.session.noteMinutes * 60 : 0;
  return {
    reviews,
    dueCount: due.length,
    deferredReviews: due.length - reviews.length,
    newItems,
    newPaused,
    drill,
    noteId,
    tutor: true,
    minutes: {
      reviews: m(reviewSeconds),
      newItems: m(newSeconds),
      drill: m(drillSec),
      note: m(noteSec),
      total: m(reviewSeconds + newSeconds + drillSec + noteSec),
    },
    outOfTime,
  };
}

// --- The running review queue ----------------------------------------------------

/**
 * The queue of cards during a session. Cards answered wrong (or still in learning steps) come
 * back after at least `requeueGap` other cards, and never right after a card of the same item.
 */
export interface ReviewQueue {
  /** Card ids still to show, first is current. */
  pending: string[];
  done: number;
}

export const itemOfCard = (cardId: string): string => cardId.slice(0, cardId.indexOf(':'));

export function startQueue(cardIds: readonly string[]): ReviewQueue {
  return { pending: [...cardIds], done: 0 };
}

/** Insert a card at or after `from`, moving later until neither neighbour is the same item. */
export function insertAvoidingNeighbours(list: string[], cardId: string, from: number): string[] {
  const item = itemOfCard(cardId);
  const out = [...list];
  let pos = Math.min(from, out.length);
  while (pos < out.length && (itemOfCard(out[pos - 1] ?? '') === item || itemOfCard(out[pos] ?? '') === item)) pos += 1;
  if (pos === out.length && out.length > 0 && itemOfCard(out[pos - 1]!) === item) {
    // Only same-item neighbours remain; search backwards for a gap instead.
    for (let p = Math.min(from, out.length) - 1; p > 0; p--) {
      if (itemOfCard(out[p - 1]!) !== item && itemOfCard(out[p]!) !== item) {
        pos = p;
        break;
      }
    }
  }
  out.splice(pos, 0, cardId);
  return out;
}

/**
 * Finish the current card. `nextDue` is the card's new due time: if it falls within the
 * learn-ahead window it comes back later in this session.
 */
export function answerCurrent(q: ReviewQueue, nextDue: number, now: number): ReviewQueue {
  const [current, ...rest] = q.pending;
  if (current === undefined) return q;
  const comesBack = nextDue <= now + tuning.session.learnAheadMinutes * 60_000;
  const pending = comesBack ? insertAvoidingNeighbours(rest, current, tuning.session.requeueGap) : rest;
  // If the next card is a sibling of the one just shown, bring the first other item forward.
  const item = itemOfCard(current);
  if (pending.length > 1 && itemOfCard(pending[0]!) === item) {
    const j = pending.findIndex((id) => itemOfCard(id) !== item);
    if (j > 0) pending.unshift(...pending.splice(j, 1));
  }
  return { pending, done: q.done + 1 };
}

/** Add newly taught cards, spread among the remaining reviews. */
export function addToQueue(q: ReviewQueue, cardIds: readonly string[]): ReviewQueue {
  let pending = [...q.pending];
  cardIds.forEach((id, i) => {
    pending = insertAvoidingNeighbours(pending, id, Math.min(pending.length, (i + 1) * 2));
  });
  return { ...q, pending };
}

// --- Bookkeeping used when a session starts or ends -------------------------------

/**
 * New items already taught today, by kind: items with a card still in the New state
 * (taught, not yet answered) or whose first answer was today.
 */
export function taughtToday(
  cards: readonly CardRow[],
  logs: readonly { cardId: string; stateBefore: number; reviewedAt: number }[],
  now: number,
): Partial<Record<NewItemKind, number>> {
  const start = studyDayStart(now);
  const items = new Set<string>();
  for (const c of cards) if (c.state === 0 && c.origin === 'taught') items.add(c.itemId);
  for (const l of logs) if (l.stateBefore === 0 && l.reviewedAt >= start) items.add(itemOfCard(l.cardId));
  const out: Partial<Record<NewItemKind, number>> = {};
  for (const id of items) {
    const k = newKind(id);
    if (k) out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Lessons whose reviewable items all have cards now (so the lesson counts as complete). */
export function lessonsNowComplete(index: ContentIndex, cardedItems: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const p of index.packs) {
    for (const l of p.lessons) {
      const items = l.itemIds.filter((id) => newKind(id) !== null);
      if (items.length > 0 && items.every((id) => cardedItems.has(id))) out.push(l.id);
    }
  }
  return out;
}
