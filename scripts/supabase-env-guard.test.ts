import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { findProductionDataRisk } = require('./supabase-env-guard.cjs') as {
  findProductionDataRisk: (env: Record<string, string | undefined>, root: string) => string | null;
};

const DEV_URL = 'https://dev-ref.supabase.co';
const PROD_URL = 'https://prod-ref.supabase.co';

function projectRoot(developmentUrl?: string): string {
  const root = mkdtempSync(join(tmpdir(), 'vasuli-env-guard-'));
  if (developmentUrl !== undefined) {
    writeFileSync(join(root, '.env.development.local'), `EXPO_PUBLIC_SUPABASE_URL=${developmentUrl}\n`);
  }
  return root;
}

describe('findProductionDataRisk', () => {
  it('flags a bundle that fell back to another project while Dev is configured', () => {
    const message = findProductionDataRisk(
      { EXPO_PUBLIC_SUPABASE_URL: PROD_URL, NODE_ENV: 'production' },
      projectRoot(DEV_URL),
    );
    expect(message).toContain('prod-ref.supabase.co');
    expect(message).toContain('dev-ref.supabase.co');
    expect(message).toContain('npm run start:prod');
  });

  it('allows the Dev project in any mode', () => {
    expect(findProductionDataRisk({ EXPO_PUBLIC_SUPABASE_URL: DEV_URL, NODE_ENV: 'production' }, projectRoot(DEV_URL)))
      .toBeNull();
  });

  it.each([
    ['start:prod', { VASULI_PRODUCTION_METRO: '1' }],
    ['EAS Build', { EAS_BUILD: 'true' }],
    ['explicit opt-in', { VASULI_ALLOW_PRODUCTION_DATA: '1' }],
  ])('allows another project for %s', (_label, flags) => {
    expect(findProductionDataRisk({ EXPO_PUBLIC_SUPABASE_URL: PROD_URL, ...flags }, projectRoot(DEV_URL))).toBeNull();
  });

  it('does nothing on machines without a Dev env file, such as CI', () => {
    expect(findProductionDataRisk({ EXPO_PUBLIC_SUPABASE_URL: PROD_URL }, projectRoot())).toBeNull();
  });

  it('does nothing when no Supabase URL is selected', () => {
    expect(findProductionDataRisk({}, projectRoot(DEV_URL))).toBeNull();
  });
});
