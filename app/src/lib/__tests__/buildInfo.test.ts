import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const constants = vi.hoisted(() => ({ expoConfig: null as unknown }));
vi.mock('expo-constants', () => ({ default: constants }));
import { appVersion, buildLabel, shortGitSha } from '@/lib/buildInfo';

beforeEach(() => {
  constants.expoConfig = { version: '1.0.6', android: { versionCode: 15 }, extra: { gitSha: '0123456789abcdef' } };
});

describe('build identity', () => {
  it('is the version and the short commit', () => {
    expect([appVersion(), shortGitSha(), buildLabel()]).toEqual(['1.0.6', '0123456', '1.0.6 (0123456)']);
  });
  it('is the version alone for a local build', () => {
    constants.expoConfig = { version: '1.0.6', extra: { gitSha: null } };
    expect([shortGitSha(), buildLabel()]).toEqual([null, '1.0.6']);
  });
  it('is shown in About and logged at launch', () => {
    const read = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8');
    expect(read('src/screens/AboutScreen.tsx')).toContain('buildLabel()');
    expect(read('App.tsx')).toMatch(/name: 'app_launched',\s+properties: \{\s+platform: Platform\.OS,\s+version: appVersion\(\),\s+gitSha: shortGitSha\(\),/);
  });
});
