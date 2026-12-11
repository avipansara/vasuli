const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

/**
 * Expo picks env files by mode. Development mode loads `.env.development.local`
 * (the Dev project), but production mode (`expo start --no-dev`, `expo export`,
 * local release builds) skips it and falls back to `.env`, which holds the
 * production credentials for `npm run start:prod`. That silently points a
 * local bundle at production data.
 *
 * Returns an error message when this machine has a Dev project configured but
 * the bundle is about to use a different Supabase project without opting in.
 */
function findProductionDataRisk(env, root) {
  if (
    env.VASULI_PRODUCTION_METRO === '1' // npm run start:prod
    || env.EAS_BUILD === 'true'
    || env.VASULI_ALLOW_PRODUCTION_DATA === '1'
  ) {
    return null;
  }

  const developmentFile = path.join(root, '.env.development.local');
  if (!fs.existsSync(developmentFile)) return null;

  const developmentUrl = parseEnv(fs.readFileSync(developmentFile, 'utf8')).EXPO_PUBLIC_SUPABASE_URL;
  const selectedUrl = env.EXPO_PUBLIC_SUPABASE_URL;
  if (!developmentUrl || !selectedUrl || selectedUrl === developmentUrl) return null;

  const host = (url) => {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  };

  return [
    `This bundle would use Supabase ${host(selectedUrl)}, not the Dev project ${host(developmentUrl)} in .env.development.local.`,
    `Expo skips .env.development.local outside development mode (NODE_ENV=${env.NODE_ENV ?? 'unset'}) and falls back to .env.`,
    'To use Dev data, load it into the shell first:',
    '  set -a; . ./.env.development.local; set +a; npx expo start --dev-client --no-dev',
    'To use production data on purpose, run npm run start:prod, or set VASULI_ALLOW_PRODUCTION_DATA=1.',
  ].join('\n');
}

module.exports = { findProductionDataRisk };
