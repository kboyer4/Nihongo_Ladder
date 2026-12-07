import type { PlacedTrack, SkillTrack } from '../../content/schema';

export const TRACK_LABELS: Record<SkillTrack, string> = {
  kana: 'Kana',
  kanji: 'Kanji',
  vocabulary: 'Vocabulary',
  grammar: 'Grammar',
  listening: 'Listening',
  speaking: 'Speaking',
  reading: 'Reading',
  writing: 'Writing',
};

export const trackLabel = (t: PlacedTrack | SkillTrack | string): string => TRACK_LABELS[t as SkillTrack] ?? t;
