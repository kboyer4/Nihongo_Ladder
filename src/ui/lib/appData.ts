/**
 * Loads everything the screens need and keeps it fresh after each change.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadBundledPacks, loadPlacementBanks } from '../../content/bundled';
import type { LoadedContent, PackError } from '../../content/loader';
import { PLACED_TRACKS, type PlacedTrack, type PlacementBank } from '../../content/schema';
import { buildIndex, type ContentIndex } from '../../core/cards';
import { buildLookup, type ItemLookup } from '../../core/items';
import type { CardRow, ReviewLogRow } from '../../core/scheduler';
import type { TestAttempt } from '../../core/gates';
import { normaliseTrackRungs } from '../../core/ladder';
import { applyPlacement, estimateUntested, type PlacementResult } from '../../core/placement';
import type { TrackProgress } from '../../core/report';
import { planVerifyCards } from '../../core/verify';
import * as backend from './backend';

export interface AppData {
  content: LoadedContent;
  index: ContentIndex;
  lookup: ItemLookup;
  banks: Map<string, PlacementBank>;
  bankErrors: PackError[];
  profile: backend.Profile;
  status: backend.AppStatus;
  cardStates: Map<string, number>;
  cardIds: Set<string>;
  /** Every card with full FSRS state. */
  cards: CardRow[];
  /** Review log of the last LOG_DAYS days (weekly summary, streak, taught-today counts). */
  logs: ReviewLogRow[];
  sessions: backend.StudySession[];
  completedLessons: Set<string>;
  attempts: TestAttempt[];
  tracks: Record<PlacedTrack, TrackProgress>;
}

const LOG_DAYS = 400;

export function tracksOf(profile: backend.Profile): Record<PlacedTrack, TrackProgress> {
  const rungs = normaliseTrackRungs(profile.trackRungs);
  const out = {} as Record<PlacedTrack, TrackProgress>;
  for (const t of PLACED_TRACKS) out[t] = { rung: rungs[t], ceiling: Math.max(rungs[t], profile.trackCeilings[t] ?? 1) };
  return out;
}

export function useAppData() {
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const since = Date.now() - LOG_DAYS * 86_400_000;
      const [content, { banks, errors: bankErrors }, profile, status, cards, lessons, attempts, logs, sessions] = await Promise.all([
        loadBundledPacks(),
        loadPlacementBanks(),
        backend.getProfile(),
        backend.appStatus(),
        backend.allCards(),
        backend.lessonsProgress(),
        backend.testAttempts(),
        backend.reviewLogsSince(since),
        backend.studySessionsSince(since),
      ]);
      const index = buildIndex(content.packs);
      // Reconcile: every placed track has verify cards for the rungs below it. Idempotent,
      // so content added in a later pack version gets its verify cards on next launch.
      const cardIds = new Set(cards.map((c) => c.id));
      if (profile.placed) {
        const now = Date.now();
        const missing = PLACED_TRACKS.flatMap((t) => planVerifyCards(index, t, profile.trackCeilings[t] ?? 1, cardIds, now));
        if (missing.length > 0) {
          await backend.insertCards(missing);
          for (const c of missing) {
            cards.push({ ...c, elapsedDays: 0, learningSteps: 0, lapses: 0, suspended: false, leech: false });
            cardIds.add(c.id);
          }
        }
      }
      setData({
        content,
        index,
        lookup: buildLookup(content.packs),
        banks,
        bankErrors,
        profile,
        status,
        cardStates: new Map(cards.map((c) => [c.id, c.state])),
        cardIds,
        cards,
        logs,
        sessions,
        completedLessons: new Set(lessons.filter((l) => l.status === 'completed').map((l) => l.lessonId)),
        attempts,
        tracks: tracksOf(profile),
      });
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const actions = useMemo(
    () => ({
      async saveProfile(patch: backend.ProfilePatch) {
        try {
          await backend.updateProfile(patch);
        } catch (e) {
          setError(String(e));
        }
        await refresh();
      },
      /** Save tested results, estimate the untested tracks, then add verify cards. */
      async savePlacement(results: PlacementResult[]) {
        if (!data) return;
        const now = Date.now();
        const p = data.profile;
        let state = applyPlacement({ trackRungs: p.trackRungs, trackCeilings: p.trackCeilings, placement: p.placement }, results, now);
        state = applyPlacement(state, estimateUntested(state.placement), now);
        await backend.updateProfile({ ...state, placed: true });
        await refresh();
      },
      async recordAttempt(attempt: TestAttempt, patch?: backend.ProfilePatch) {
        await backend.addTestAttempt(attempt);
        if (patch) await backend.updateProfile(patch);
        await refresh();
      },
      refresh,
      showError: (e: unknown) => setError(String(e)),
      dismissError: () => setError(null),
    }),
    [data, refresh],
  );

  return { data, error, actions };
}

export type Actions = ReturnType<typeof useAppData>['actions'];
