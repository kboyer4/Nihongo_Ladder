/**
 * Ladder position helpers. Pure logic (no React or Tauri).
 */
import { PLACED_TRACKS, type PlacedTrack } from '../content/schema';

export type TrackRungs = Record<PlacedTrack, number>;

/** Fill in missing or out-of-range tracks with rung 1. */
export function normaliseTrackRungs(raw: Record<string, unknown>): TrackRungs {
  const out = {} as TrackRungs;
  for (const t of PLACED_TRACKS) {
    const v = raw[t];
    out[t] = typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 12 ? v : 1;
  }
  return out;
}

/** The overall rung is the lowest of the seven placed tracks. */
export function overallRung(rungs: TrackRungs): number {
  return Math.min(...PLACED_TRACKS.map((t) => rungs[t]));
}
