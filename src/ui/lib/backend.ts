/**
 * The only bridge to the Rust core. In a plain browser (vite dev, UI tests) it falls back
 * to an in-memory profile so screens can be developed without Tauri.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { tuning } from '../../config/tuning';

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

export interface Profile {
  trackRungs: Record<string, number>;
  dailyMinutes: 15 | 30 | 60;
  onlineMode: boolean;
  settings: Record<string, unknown>;
  schemaVersion: number;
  placed: boolean;
  createdAt: number;
}

export type ProfilePatch = Partial<Pick<Profile, 'trackRungs' | 'dailyMinutes' | 'settings' | 'placed'>>;

let memoryProfile: Profile = {
  trackRungs: {},
  dailyMinutes: tuning.session.defaultDailyMinutes,
  onlineMode: false,
  settings: {},
  schemaVersion: 1,
  placed: false,
  createdAt: Date.now(),
};

export const inTauri = (): boolean => isTauri();

export async function appStatus(): Promise<AppStatus> {
  if (!inTauri()) return { dataDir: '(browser preview: nothing is saved)', appVersion: 'dev', db: null, dbError: null };
  return invoke<AppStatus>('app_status');
}

export async function getProfile(): Promise<Profile> {
  if (!inTauri()) return memoryProfile;
  return invoke<Profile>('profile_get');
}

export async function updateProfile(patch: ProfilePatch): Promise<Profile> {
  if (!inTauri()) {
    memoryProfile = { ...memoryProfile, ...patch };
    return memoryProfile;
  }
  return invoke<Profile>('profile_update', { patch });
}
