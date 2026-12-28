import * as Application from 'expo-application';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/** Web has no native binary, and Expo Go's native version is its own. */
function usesConfigVersion(): boolean {
  return Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

/**
 * Returns the user-facing version used for release comparisons.
 */
export function getInstalledAppVersion(): string | null {
  const configVersion = Constants.expoConfig?.version?.trim() || null;
  if (usesConfigVersion()) return configVersion;
  return Application.nativeApplicationVersion?.trim() || configVersion;
}

/**
 * User-facing version string.
 *
 * - **Store / dev builds:** Uses the native binary's marketing version + build
 *   (`expo-application`), i.e. what App Store / Play show for that install.
 * - **Expo Go:** Native version would be Expo Go's, so we use `app.json` `version`.
 * - **Web:** `app.json` `version` only (`expo-application` is null on web).
 */
export function getAppVersionLabel(): string {
  const version = getInstalledAppVersion();
  if (!version) return 'Version';
  const build = usesConfigVersion() ? null : Application.nativeBuildVersion?.trim();
  return build ? `Version ${version} (${build})` : `Version ${version}`;
}
