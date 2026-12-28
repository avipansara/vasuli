import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { extractVersion: extractDevVersion } = require('./migrate-dev.cjs') as {
  extractVersion: (filename: string) => string;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { extractVersion: extractProdVersion } = require('./promote-migrations.cjs') as {
  extractVersion: (filename: string) => string;
};

describe('migrations workflow scripts', () => {
  describe('extractVersion', () => {
    it('extracts numeric timestamp prefix from migration filename', () => {
      expect(extractDevVersion('20260912120000_add_feature.sql')).toBe('20260912120000');
      expect(extractProdVersion('20260912120000_add_feature.sql')).toBe('20260912120000');
    });

    it('throws when filename does not begin with a numeric timestamp', () => {
      expect(() => extractDevVersion('invalid_migration.sql')).toThrow(/numeric timestamp/);
      expect(() => extractProdVersion('invalid_migration.sql')).toThrow(/numeric timestamp/);
    });
  });
});
