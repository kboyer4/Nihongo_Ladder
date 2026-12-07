/**
 * The 12-rung ladder. Kanji and word counts are cumulative tuning values (community
 * estimates; the JLPT publishes no official lists), not rules. CEFR bands follow the
 * reference levels printed on JLPT score reports since December 2025; C2 at Rung 12 is
 * this app's own target.
 */
import type { CefrLevel } from '../content/schema';

export interface RungInfo {
  id: number;
  jlpt: string;
  cefr: { from: CefrLevel; to: CefrLevel };
  targets: { kanji: number; words: number };
  languageFocus: string;
  japanFocus: string;
}

export const LADDER: readonly RungInfo[] = [
  { id: 1, jlpt: 'Pre-N5', cefr: { from: 'pre-A1', to: 'pre-A1' }, targets: { kanji: 0, words: 100 },
    languageFocus: 'Kana check, sounds, long vowels, small っ, pitch accent basics',
    japanFocus: 'Map of Japan, regions and prefectures, greetings and bowing' },
  { id: 2, jlpt: 'N5, part 1', cefr: { from: 'A1', to: 'A1' }, targets: { kanji: 50, words: 400 },
    languageFocus: 'です/ます, core particles, numbers, time, counters',
    japanFocus: 'Home manners, shoes off, money and paying, the konbini' },
  { id: 3, jlpt: 'N5, part 2', cefr: { from: 'A1', to: 'A1' }, targets: { kanji: 100, words: 800 },
    languageFocus: 'Verb groups, て-form, adjectives, ある/いる, requests',
    japanFocus: 'Table manners, chopstick taboos, trains and IC cards' },
  { id: 4, jlpt: 'N4, part 1', cefr: { from: 'A2', to: 'A2' }, targets: { kanji: 200, words: 1150 },
    languageFocus: 'Plain form, casual speech, 〜たい, 〜ている, comparisons',
    japanFocus: 'Seasons, national holidays, shrines versus temples' },
  { id: 5, jlpt: 'N4, part 2', cefr: { from: 'A2', to: 'A2' }, targets: { kanji: 300, words: 1500 },
    languageFocus: 'Potential, volitional, giving and receiving',
    japanFocus: 'Housing, garbage sorting rules, earthquake preparedness' },
  { id: 6, jlpt: 'N3, part 1', cefr: { from: 'A2', to: 'B1' }, targets: { kanji: 475, words: 2600 },
    languageFocus: 'Passive, causative, intro to keigo, 〜んです',
    japanFocus: 'Workplace culture, senpai and kōhai, history from Jōmon to Heian' },
  { id: 7, jlpt: 'N3, part 2', cefr: { from: 'B1', to: 'B1' }, targets: { kanji: 650, words: 3750 },
    languageFocus: 'Conditionals (と ば たら なら), そうだ ようだ らしい',
    japanFocus: 'Everyday law: kōban, residence card, legal ages, driving rules; Kamakura to Edo' },
  { id: 8, jlpt: 'N2, part 1', cefr: { from: 'B1', to: 'B2' }, targets: { kanji: 825, words: 4900 },
    languageFocus: 'Written style (だ/である), formal connectors, news vocabulary',
    japanFocus: 'Government, the Constitution, elections; Meiji to 1945' },
  { id: 9, jlpt: 'N2, part 2', cefr: { from: 'B2', to: 'B2' }, targets: { kanji: 1000, words: 6000 },
    languageFocus: 'Full keigo, business email and phone',
    japanFocus: 'Postwar Japan, the economy, media and pop culture' },
  { id: 10, jlpt: 'N1, part 1', cefr: { from: 'B2', to: 'C1' }, targets: { kanji: 1500, words: 8000 },
    languageFocus: 'Advanced grammar, nuance, editorials, idioms',
    japanFocus: 'Courts and the legal system, contracts, labor law, tax' },
  { id: 11, jlpt: 'N1, part 2', cefr: { from: 'C1', to: 'C1' }, targets: { kanji: 2136, words: 10000 },
    languageFocus: 'Essays, debate, literary and formal grammar',
    japanFocus: 'Aging society, immigration, regional life, current issues' },
  { id: 12, jlpt: 'Beyond N1', cefr: { from: 'C1', to: 'C2' }, targets: { kanji: 2136, words: 15000 },
    languageFocus: 'Native media, Kansai and other dialects, a taste of classical Japanese',
    japanFocus: 'Free-choice deep dives in any track' },
];

export function rungInfo(id: number): RungInfo {
  const r = LADDER[id - 1];
  if (!r) throw new Error(`no rung ${id}`);
  return r;
}
