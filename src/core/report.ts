/**
 * CEFR-style can-do statements and the school-style progress report (Ladder English parity).
 */
import { LADDER } from '../config/ladder';
import { PLACED_TRACKS, type Pack, type PlacedTrack, type SkillTrack } from '../content/schema';
import { demonstratedCefr } from './gates';

export interface CanDoStatus {
  id: string;
  rung: number;
  track: SkillTrack;
  text: string;
  met: boolean;
}

export interface TrackProgress {
  rung: number;
  /** Highest rung Kyle may set this track to. */
  ceiling: number;
}

/**
 * A statement is met once its track has climbed past its rung (placed above it or passed its
 * gate). Kana statements are met by the quick kana check.
 */
export function canDoStatuses(packs: readonly Pack[], tracks: Record<PlacedTrack, TrackProgress>, kanaCheckPassed: boolean): CanDoStatus[] {
  const out: CanDoStatus[] = [];
  for (const pack of [...packs].sort((a, b) => a.rung.id - b.rung.id)) {
    for (const c of pack.rung.canDo) {
      const met = c.track === 'kana' ? kanaCheckPassed : tracks[c.track as PlacedTrack].ceiling > pack.rung.id;
      out.push({ id: c.id, rung: pack.rung.id, track: c.track, text: c.text, met });
    }
  }
  return out;
}

export interface SkillReport {
  track: PlacedTrack;
  rung: number;
  jlpt: string;
  cefr: string;
  metCount: number;
  totalCount: number;
  /** Unmet statements on the track's current rung: what to aim for next. */
  nextTargets: string[];
}

export interface ProgressReport {
  skills: SkillReport[];
  overallRung: number;
  /** Tracks at or above the average rung, highest first. */
  strengths: PlacedTrack[];
  /** Tracks holding the overall rung down. */
  focus: PlacedTrack[];
}

export function buildReport(packs: readonly Pack[], tracks: Record<PlacedTrack, TrackProgress>, kanaCheckPassed: boolean): ProgressReport {
  const statuses = canDoStatuses(packs, tracks, kanaCheckPassed);
  const skills = PLACED_TRACKS.map((track): SkillReport => {
    const rung = tracks[track].rung;
    const mine = statuses.filter((s) => s.track === track);
    return {
      track,
      rung,
      jlpt: LADDER[rung - 1]!.jlpt,
      cefr: demonstratedCefr(rung),
      metCount: mine.filter((s) => s.met).length,
      totalCount: mine.length,
      nextTargets: mine.filter((s) => !s.met && s.rung === rung).map((s) => s.text),
    };
  });
  const rungs = skills.map((s) => s.rung);
  const overallRung = Math.min(...rungs);
  const mean = rungs.reduce((a, b) => a + b, 0) / rungs.length;
  const strengths = skills
    .filter((s) => s.rung >= mean && s.rung > overallRung)
    .sort((a, b) => b.rung - a.rung)
    .map((s) => s.track);
  const focus = skills.filter((s) => s.rung === overallRung).map((s) => s.track);
  return { skills, overallRung, strengths, focus };
}
