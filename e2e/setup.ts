import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { TestProject } from 'vitest/node';

export const APP = resolve('src-tauri/target/release/nihongo-ladder');

let driver: ChildProcess | undefined;
let dataDir: string | undefined;

export async function setup(project: TestProject): Promise<void> {
  if (!existsSync(APP)) throw new Error(`No release build at ${APP}. Run: npm run tauri:build`);
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('No display. Run headless with: xvfb-run -a npm run test:e2e');
  const bin = [join(homedir(), '.cargo/bin/tauri-driver'), 'tauri-driver'].find((p) => p === 'tauri-driver' || existsSync(p))!;
  // A throwaway profile: the test never touches ~/.local/share/nihongo-ladder.
  dataDir = mkdtempSync(join(tmpdir(), 'nihongo-ladder-e2e-'));
  driver = spawn(bin, ['--port', '4444'], { env: { ...process.env, NIHONGO_LADDER_DATA_DIR: dataDir }, stdio: 'inherit' });
  await new Promise((r) => setTimeout(r, 1500));
  project.provide('dataDir', dataDir);
}

export async function teardown(): Promise<void> {
  driver?.kill();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
}

declare module 'vitest' {
  export interface ProvidedContext {
    dataDir: string;
  }
}
