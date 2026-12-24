/** Which build is running: version, Android version code and the commit it was built from. */
import Constants from 'expo-constants';

type BuildConfig = {
  version?: string;
  android?: { versionCode?: number };
  extra?: { gitSha?: unknown };
};

function config(): BuildConfig {
  return (Constants?.expoConfig as BuildConfig | null | undefined) ?? {};
}

export function appVersion(): string {
  return config().version ?? 'unknown';
}

/** Seven characters, or null for a build that was not made from a known commit. */
export function shortGitSha(): string | null {
  const sha = config().extra?.gitSha;
  return typeof sha === 'string' && sha.length >= 7 ? sha.slice(0, 7) : null;
}

/** "1.0.6 (abc1234)" */
export function buildLabel(): string {
  const sha = shortGitSha();
  return sha ? `${appVersion()} (${sha})` : appVersion();
}

/** Changes with every app update, JavaScript-only updates included. */
export function buildId(): string {
  return [appVersion(), config().android?.versionCode ?? 0, shortGitSha() ?? 'local'].join('+');
}
