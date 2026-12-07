/**
 * Card types per item kind (Spaced repetition: card types). Each direction is its own card,
 * so knowing a word's meaning and producing it are scheduled apart.
 */
import type { JapanNote, Pack, SkillTrack } from '../content/schema';

export const CARD_TYPES = {
  kana: ['char-to-sound', 'audio-to-kana'],
  /** Handwriting from meaning is optional and only created when Kyle turns it on. */
  kanji: ['meaning', 'reading-in-word'],
  word: ['ja-en', 'en-ja', 'audio-meaning'],
  grammar: ['cloze', 'build', 'pick-pattern'],
} as const;

export const OPTIONAL_CARD_TYPES = { kanji: ['handwriting'] } as const;

export type ItemKind = 'kana' | 'kanji' | 'word' | 'grammar' | 'note' | 'sent';

export function itemKind(itemId: string): ItemKind {
  const prefix = itemId.slice(0, itemId.indexOf('-'));
  switch (prefix) {
    case 'kana':
    case 'kanji':
    case 'word':
    case 'grammar':
    case 'note':
      return prefix;
    case 'sent':
      return 'sent';
    default:
      throw new Error(`not an item id: ${itemId}`);
  }
}

export const cardId = (itemId: string, cardType: string): string => `${itemId}:${cardType}`;

/** Card types for one item. Japan facts get one card per review question (q0, q1, q2). */
export function cardTypesFor(itemId: string, opts: { handwriting?: boolean; note?: JapanNote } = {}): string[] {
  const kind = itemKind(itemId);
  switch (kind) {
    case 'kana':
    case 'word':
    case 'grammar':
      return [...CARD_TYPES[kind]];
    case 'kanji':
      return opts.handwriting ? [...CARD_TYPES.kanji, ...OPTIONAL_CARD_TYPES.kanji] : [...CARD_TYPES.kanji];
    case 'note':
      return (opts.note?.reviewQuestions ?? []).map((_, i) => `q${i}`);
    case 'sent':
      return []; // sentences are examples, not review items
  }
}

/** Everything the packs say about where items are taught. */
export interface ContentIndex {
  packs: Pack[];
  /** itemIds taught by lessons of a track on a rung, in lesson order. */
  itemsByTrackRung: Map<string, string[]>;
  /** lessonIds of a track on a rung, in order. */
  lessonsByTrackRung: Map<string, string[]>;
  /** The lesson that first teaches each item (for "lesson linked" on failed verify cards). */
  lessonOfItem: Map<string, string>;
  notes: Map<string, JapanNote>;
}

export const trackRungKey = (track: SkillTrack, rung: number): string => `${track}@${rung}`;

export function buildIndex(packs: Pack[]): ContentIndex {
  const itemsByTrackRung = new Map<string, string[]>();
  const lessonsByTrackRung = new Map<string, string[]>();
  const lessonOfItem = new Map<string, string>();
  const notes = new Map<string, JapanNote>();
  for (const pack of packs) {
    for (const n of pack.japanNotes) notes.set(n.id, n);
    const lessons = [...pack.lessons].sort((a, b) => a.order - b.order);
    for (const l of lessons) {
      const key = trackRungKey(l.track, l.rungId);
      lessonsByTrackRung.set(key, [...(lessonsByTrackRung.get(key) ?? []), l.id]);
      const items = itemsByTrackRung.get(key) ?? [];
      for (const id of l.itemIds) {
        if (itemKind(id) === 'sent') continue;
        if (!items.includes(id)) items.push(id);
        if (!lessonOfItem.has(id)) lessonOfItem.set(id, l.id);
      }
      itemsByTrackRung.set(key, items);
    }
  }
  return { packs, itemsByTrackRung, lessonsByTrackRung, lessonOfItem, notes };
}

/** All card ids a track's lessons on one rung create. */
export function cardIdsForTrackRung(index: ContentIndex, track: SkillTrack, rung: number, opts: { handwriting?: boolean } = {}): string[] {
  const items = index.itemsByTrackRung.get(trackRungKey(track, rung)) ?? [];
  return items.flatMap((id) => cardTypesFor(id, { ...opts, note: index.notes.get(id) }).map((t) => cardId(id, t)));
}
