/**
 * EAS builds the uploaded android/ folder as it is, without running the config plugins. It is not in
 * git, so this checks the copy on the machine that starts the build (N-0082).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const app = resolve(__dirname, '../../..');
const android = join(app, 'android');
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const loadConfig = async () => {
  vi.resetModules();
  return (await import('../../../app.config')).default;
};
afterEach(() => vi.unstubAllEnvs());

describe('app config', () => {
  it('uses one version for the app and the runtime', async () => {
    const config = await loadConfig();
    expect(config.version).toBe('1.0.6');
    expect(config.runtimeVersion).toBe(config.version);
  });

  it('carries the commit EAS builds from', async () => {
    vi.stubEnv('EAS_BUILD_GIT_COMMIT_HASH', '0123456789abcdef0123456789abcdef01234567');
    expect((await loadConfig()).extra?.gitSha).toBe('0123456789abcdef0123456789abcdef01234567');
  });
});

describe.skipIf(!existsSync(android))('uploaded android project', () => {
  it('has the same version, version code and runtime version', async () => {
    const config = await loadConfig();
    const gradle = read(join(android, 'app/build.gradle'));
    expect(gradle.match(/versionName "([^"]+)"/)?.[1]).toBe(config.version);
    expect(Number(gradle.match(/versionCode (\d+)/)?.[1])).toBe(config.android?.versionCode);
    expect(read(join(android, 'app/src/main/res/values/strings.xml'))).toContain(
      `<string name="expo_runtime_version">${config.runtimeVersion}</string>`,
    );
  });

  it('has the exact-alarm module the plugin generates, registered in the app', async () => {
    const sources = 'app/src/main/java/com/fissioncorporation/reclaim';
    const root = mkdtempSync(join(tmpdir(), 'exact-alarm-'));
    try {
      mkdirSync(join(root, sources), { recursive: true });
      writeFileSync(join(root, sources, 'MainActivity.kt'), 'package com.fissioncorporation.reclaim\n');
      const plugin = await import('../../../plugins/withExactAlarmModule');
      expect(plugin.default.writeExactAlarmSources(root)).toBe(true);
      for (const file of ['ExactAlarmModule.kt', 'ExactAlarmPackage.kt']) {
        expect(read(join(android, sources, file))).toBe(read(join(root, sources, file)));
      }
      expect(read(join(android, sources, 'MainApplication.kt'))).toContain('ExactAlarmPackage()');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
