import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import vitestConfig from '@/vitest.config';

/**
 * Repository rules that used to live as prose in AGENTS.md. Each failure
 * message says what to do, so the rule needs no separate documentation.
 */
const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const SKIP_DIRS = new Set(['node_modules', '.git', 'ios', 'android', 'dist', '.expo', 'marketing']);

function walk(dir: string, out: string[] = []): string[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return out;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.github' && entry.name !== '.eas') continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

const precommitSteps = () =>
  JSON.parse(read('package.json')).scripts.precommit.split('&&').map((step: string) => step.trim());

describe('CI runs the same checks as npm run precommit', () => {
  for (const workflow of ['.github/workflows/ci-validation.yml', '.github/workflows/production-build.yml']) {
    it(workflow, () => {
      const runs = [...read(workflow).matchAll(/^\s*run:\s*(.+)$/gm)].map(match => match[1].trim());
      const missing = precommitSteps().filter((step: string) => !runs.includes(step));
      expect(missing, `add these precommit steps to ${workflow}`).toEqual([]);
    });
  }
});

describe('every test file is collected by Vitest', () => {
  it('has no test files outside vitest.config.ts include globs', () => {
    const include = vitestConfig.test?.include ?? [];
    const orphans = walk('.')
      .map(file => file.replace(/^\.\//, ''))
      .filter(file => /\.test\.tsx?$/.test(file) && !file.startsWith('tester-e2e/'))
      .filter(file => !include.some(glob => path.matchesGlob(file, glob)));
    expect(orphans, 'move these tests under an included directory or extend vitest.config.ts include').toEqual([]);
  });
});

describe('eas update commands name an environment', () => {
  it('passes --environment to every eas update in scripts and workflows', () => {
    const files = ['package.json', ...walk('scripts'), ...walk('.github'), ...walk('.eas')]
      .filter(file => /\.(json|cjs|js|ts|ya?ml)$/.test(file) && !file.endsWith('.test.ts'));
    const offenders = files.flatMap(file =>
      read(file)
        .split('\n')
        .filter(line => /\beas(-cli(@\S+)?)?\s+update\b/.test(line) && !line.includes('--environment'))
        .map(line => `${file}: ${line.trim()}`),
    );
    expect(offenders, 'manual and scripted eas update runs must pass --environment preview|production').toEqual([]);
  });
});

/**
 * Colors belong in constants/theme.ts as light/dark tokens read through
 * useThemeColors(). Existing literals are grandfathered per file; the count
 * may only go down. After removing literals, rewrite the baseline with
 * UPDATE_COLOR_BASELINE=1 npx vitest run scripts/repo-rules.test.ts
 */
const COLOR_LITERAL = /['"`](#[0-9a-fA-F]{3,8}|white|black|rgba?\([^'"`]*\))['"`]/g;
const COLOR_DIRS = ['app', 'components', 'hooks', 'contexts'];
const BASELINE_FILE = 'scripts/color-literal-baseline.json';

function countColorLiterals(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of COLOR_DIRS.flatMap(dir => walk(dir))) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
    const count = read(file).match(COLOR_LITERAL)?.length ?? 0;
    if (count) counts[file] = count;
  }
  return counts;
}

describe('color literals outside the theme only decrease', () => {
  it('stays at or below the per-file baseline', () => {
    if (process.env.UPDATE_COLOR_BASELINE) {
      fs.writeFileSync(path.join(root, BASELINE_FILE), `${JSON.stringify(countColorLiterals(), null, 2)}\n`);
    }
    const baseline: Record<string, number> = JSON.parse(read(BASELINE_FILE));
    const grown = Object.entries(countColorLiterals())
      .filter(([file, count]) => count > (baseline[file] ?? 0))
      .map(([file, count]) => `${file}: ${count} (baseline ${baseline[file] ?? 0})`);
    expect(
      grown,
      'use useThemeColors() tokens from constants/theme.ts (add a light/dark token if none fits) instead of color literals',
    ).toEqual([]);
  });
});
