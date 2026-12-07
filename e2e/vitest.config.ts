import { defineConfig } from 'vitest/config';

/**
 * End-to-end tests of the real desktop app through WebdriverIO and tauri-driver.
 * Needs: a release build (npm run tauri:build), tauri-driver (cargo install tauri-driver),
 * WebKitWebDriver (part of webkit2gtk-4.1 on Arch/Manjaro) and a display
 * (run headless with: xvfb-run -a npm run test:e2e).
 */
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    globalSetup: ['e2e/setup.ts'],
    testTimeout: 180_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
