/**
 * The only bridge to the Rust core. In a plain browser (vite dev, UI tests) it falls back
 * to in-memory storage so screens can be developed without Tauri; nothing is saved there.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { tuning } from '../../config/tuning';
import type { TestAttempt } from '../../core/gates';
import type { CardRow, ReviewLogRow } from '../../core/scheduler';
import type { NewCard } from '../../core/verify';

export interface OpenReport {
  path: string;
  fromVersion: number;
  toVersion: number;
  snapshot: string | null;
}

export interface AppStatus {
  dataDir: string;
  appVersion: string;
  db: OpenReport | null;
  dbError: string | null;
}

export interface PlacementRecord {
  rung: number;
  method: 'test' | 'estimated';
  asked: number;
  correct: number;
  at: number;
}

export interface Profile {
  trackRungs: Record<string, number>;
  trackCeilings: Record<string, number>;
  placement: Record<string, PlacementRecord>;
  dailyMinutes: 15 | 30 | 60;
  onlineMode: boolean;
  settings: Record<string, unknown>;
  schemaVersion: number;
  placed: boolean;
  createdAt: number;
}

export type ProfilePatch = Partial<Pick<Profile, 'trackRungs' | 'trackCeilings' | 'placement' | 'dailyMinutes' | 'settings' | 'placed'>>;

export interface CardState {
  id: string;
  state: number;
  origin: 'taught' | 'verify';
  due: number;
}

export interface StudySession {
  id: number;
  startedAt: number;
  endedAt: number | null;
  minutesPlanned: number;
  activeMs: number;
  plan: unknown;
}

export interface LessonProgress {
  lessonId: string;
  status: 'started' | 'completed';
  completedAt: number | null;
}

// --- In-memory fallback for the browser preview -------------------------------
const memory = {
  profile: {
    trackRungs: {},
    trackCeilings: {},
    placement: {},
    dailyMinutes: tuning.session.defaultDailyMinutes,
    onlineMode: false,
    settings: {},
    schemaVersion: 2,
    placed: false,
    createdAt: Date.now(),
  } as Profile,
  cards: new Map<string, CardRow>(),
  lessons: new Map<string, LessonProgress>(),
  attempts: [] as TestAttempt[],
  logs: [] as ReviewLogRow[],
  sessions: [] as StudySession[],
};

const fromNewCard = (c: NewCard): CardRow => ({
  ...c,
  elapsedDays: 0,
  learningSteps: 0,
  lapses: 0,
  suspended: false,
  leech: false,
});

export const inTauri = (): boolean => isTauri();

export async function appStatus(): Promise<AppStatus> {
  if (!inTauri()) return { dataDir: '(browser preview: nothing is saved)', appVersion: 'dev', db: null, dbError: null };
  return invoke<AppStatus>('app_status');
}

export async function getProfile(): Promise<Profile> {
  if (!inTauri()) return memory.profile;
  return invoke<Profile>('profile_get');
}

export async function updateProfile(patch: ProfilePatch): Promise<Profile> {
  if (!inTauri()) {
    const next = { ...memory.profile, ...patch };
    for (const [t, r] of Object.entries(next.trackRungs)) {
      const c = next.trackCeilings[t];
      if (c !== undefined && r > c) throw new Error(`${t} cannot be moved above Rung ${c}; pass its gate test to climb`);
    }
    memory.profile = next;
    return next;
  }
  return invoke<Profile>('profile_update', { patch });
}

export async function insertCards(cards: NewCard[]): Promise<number> {
  if (!inTauri()) {
    let n = 0;
    for (const c of cards) {
      if (memory.cards.has(c.id)) continue;
      memory.cards.set(c.id, fromNewCard(c));
      n += 1;
    }
    return n;
  }
  return invoke<number>('cards_insert', { cards });
}

export async function cardStates(): Promise<CardState[]> {
  if (!inTauri()) return [...memory.cards.values()].map((c) => ({ id: c.id, state: c.state, origin: c.origin, due: c.due }));
  return invoke<CardState[]>('cards_states');
}

export async function lessonsProgress(): Promise<LessonProgress[]> {
  if (!inTauri()) return [...memory.lessons.values()];
  return invoke<LessonProgress[]>('lessons_progress');
}

export async function addTestAttempt(attempt: TestAttempt): Promise<void> {
  if (!inTauri()) {
    memory.attempts.push(attempt);
    return;
  }
  return invoke('test_attempt_add', { attempt });
}

export async function testAttempts(): Promise<TestAttempt[]> {
  if (!inTauri()) return [...memory.attempts];
  return invoke<TestAttempt[]>('test_attempts_list');
}

export async function lessonSetProgress(lessonId: string, status: 'started' | 'completed'): Promise<void> {
  if (!inTauri()) {
    const cur = memory.lessons.get(lessonId);
    if (cur?.status === 'completed') return;
    memory.lessons.set(lessonId, { lessonId, status, completedAt: status === 'completed' ? Date.now() : null });
    return;
  }
  return invoke('lesson_set_progress', { lessonId, status });
}

// --- Reviews (Milestone 3) -------------------------------------------------------

export async function allCards(): Promise<CardRow[]> {
  if (!inTauri()) return [...memory.cards.values()].map((c) => ({ ...c }));
  return invoke<CardRow[]>('cards_all');
}

/** Store newly taught cards (skips any that exist). */
export async function teachCards(cards: CardRow[]): Promise<number> {
  if (!inTauri()) {
    let n = 0;
    for (const c of cards) {
      if (memory.cards.has(c.id)) continue;
      memory.cards.set(c.id, { ...c });
      n += 1;
    }
    return n;
  }
  return invoke<number>('cards_teach', { cards });
}

/** Save one review: the card's new state and its log row together. */
export async function applyReview(card: CardRow, log: ReviewLogRow): Promise<void> {
  if (!inTauri()) {
    const cur = memory.cards.get(card.id);
    if (!cur) throw new Error(`no card ${card.id}`);
    if (cur.state !== log.stateBefore || cur.due !== log.dueBefore) throw new Error(`card ${card.id} changed since this review started; nothing was saved`);
    memory.cards.set(card.id, { ...card });
    memory.logs.push({ ...log });
    return;
  }
  return invoke('review_apply', { card, log });
}

export async function setCardFlags(id: string, flags: { leech?: boolean; suspended?: boolean }): Promise<void> {
  if (!inTauri()) {
    const cur = memory.cards.get(id);
    if (!cur) throw new Error(`no card ${id}`);
    memory.cards.set(id, { ...cur, ...flags });
    return;
  }
  return invoke('card_set_flags', { id, leech: flags.leech ?? null, suspended: flags.suspended ?? null });
}

export async function reviewLogsSince(since: number): Promise<ReviewLogRow[]> {
  if (!inTauri()) return memory.logs.filter((l) => l.reviewedAt >= since);
  return invoke<ReviewLogRow[]>('review_logs_since', { since });
}

export async function startStudySession(minutes: number, plan: unknown): Promise<StudySession> {
  if (!inTauri()) {
    const s: StudySession = { id: memory.sessions.length + 1, startedAt: Date.now(), endedAt: null, minutesPlanned: minutes, activeMs: 0, plan };
    memory.sessions.push(s);
    return s;
  }
  return invoke<StudySession>('study_session_start', { minutes, plan });
}

export async function updateStudySession(id: number, activeMs: number, ended: boolean): Promise<void> {
  if (!inTauri()) {
    const s = memory.sessions.find((x) => x.id === id);
    if (s) {
      s.activeMs = Math.max(s.activeMs, activeMs);
      if (ended && s.endedAt === null) s.endedAt = Date.now();
    }
    return;
  }
  return invoke('study_session_update', { id, activeMs, ended });
}

export async function studySessionsSince(since: number): Promise<StudySession[]> {
  if (!inTauri()) return memory.sessions.filter((s) => s.startedAt >= since);
  return invoke<StudySession[]>('study_sessions_since', { since });
}
