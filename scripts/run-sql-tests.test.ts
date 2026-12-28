import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const { expandIncludes, tapFailureLines } = createRequire(import.meta.url)('./run-sql-tests.cjs');

describe('tapFailureLines', () => {
  it('finds failures in the indented output psql prints', () => {
    const stdout = ' ok 1 - first\n not ok 2 - second\n # Looks like you failed 1 test of 2\n';

    expect(tapFailureLines(stdout)).toEqual([
      'not ok 2 - second',
      '# Looks like you failed 1 test of 2',
    ]);
  });

  it('accepts a passing suite', () => {
    expect(tapFailureLines(' ok 1 - this is not ok to skip\n 1..1\n')).toEqual([]);
  });
});

describe('expandIncludes', () => {
  const file = 'supabase/tests/helpers/session.sql';

  it('replaces every include line with the file, unchanged', () => {
    const body = readFileSync(resolve(process.cwd(), file), 'utf8');

    expect(body).toContain('$$');
    expect(expandIncludes(`BEGIN;\n-- @include ${file}\n-- again\n-- @include ${file}\nROLLBACK;`)).toBe(
      `BEGIN;\n${body}\n-- again\n${body}\nROLLBACK;`,
    );
  });

  it('throws when an included file is missing', () => {
    expect(() => expandIncludes('-- @include supabase/fixtures/missing.sql')).toThrow('missing.sql');
  });
});
