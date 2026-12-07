/**
 * The only bridge to the Rust core. In a plain browser (vite dev, UI tests) it falls back
 * to in-memory storage so screens can be developed without Tauri; nothing is saved there.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { tuning } from '../../config/tuning';
import type { TestAttempt } from '../../core/gates';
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
  cards: new Map<string, CardState>(),
  lessons: new Map<string, LessonProgress>(),
  attempts: [] as TestAttempt[],
};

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
      memory.cards.set(c.id, { id: c.id, state: c.state, origin: c.origin, due: c.due });
      n += 1;
    }
    return n;
  }
  return invoke<number>('cards_insert', { cards });
}

export async function cardStates(): Promise<CardState[]> {
  if (!inTauri()) return [...memory.cards.values()];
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
