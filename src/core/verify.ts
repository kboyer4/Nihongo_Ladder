/**
 * Verify cards (Placement and gates, rule 3). Items on rungs below a track's placement are
 * not skipped: they enter reviews with a long first interval, so old mistakes surface and
 * get fixed without re-teaching what Kyle already knows. A failed verify card drops into
 * normal reviews with its lesson linked.
 *
 * Japan Notes are not verified: Kyle has not read them yet, so they arrive as daily cards.
 */
import { State } from 'ts-fsrs';
import { tuning } from '../config/tuning';
import type { PlacedTrack } from '../content/schema';
import { cardIdsForTrackRung, type ContentIndex } from './cards';

const DAY_MS = 86_400_000;

/** Row shape the Rust `cards_insert` command takes. */
export interface NewCard {
  id: string;
  itemId: string;
  cardType: string;
  due: number;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  reps: number;
  state: number;
  lastReview: number | null;
  origin: 'taught' | 'verify';
}

/** Small stable hash so a card's spread position never changes between runs. */
export function hashUnit(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function verifyCard(id: string, now: number): NewCard {
  const days = tuning.scheduler.verifyFirstIntervalDays + Math.floor(hashUnit(id) * tuning.scheduler.verifySpreadDays);
  const sep = id.indexOf(':');
  return {
    id,
    itemId: id.slice(0, sep),
    cardType: id.slice(sep + 1),
    due: now + days * DAY_MS,
    // At 90% retention FSRS stability is roughly the interval: treat the item as known that long.
    stability: days,
    difficulty: tuning.scheduler.verifyDifficulty,
    scheduledDays: days,
    reps: 1,
    state: State.Review,
    lastReview: now,
    origin: 'verify',
  };
}

/**
 * Verify cards for every rung below `placedRung` on this track, skipping cards that exist.
 */
export function planVerifyCards(
  index: ContentIndex,
  track: PlacedTrack,
  placedRung: number,
  existingCardIds: ReadonlySet<string>,
  now: number,
): NewCard[] {
  const out: NewCard[] = [];
  for (let rung = 1; rung < placedRung; rung++) {
    for (const id of cardIdsForTrackRung(index, track, rung)) {
      if (!existingCardIds.has(id) && !id.startsWith('note-')) out.push(verifyCard(id, now));
    }
  }
  return out;
}

/** What happens to a verify card answered wrong: it becomes a normal card, lesson linked. */
export function onVerifyFailed(index: ContentIndex, cardIdValue: string): { origin: 'taught'; lessonId: string | null } {
  const itemId = cardIdValue.slice(0, cardIdValue.indexOf(':'));
  return { origin: 'taught', lessonId: index.lessonOfItem.get(itemId) ?? null };
}
