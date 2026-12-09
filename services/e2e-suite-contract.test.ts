import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd());
const read = (relativePath: string) => readFileSync(resolve(root, relativePath), 'utf8');

describe('E2E workflow contract', () => {
  it('keeps GitHub E2E workflows clean-checkout safe and out of general CI', () => {
    const smokeWorkflow = read('.github/workflows/e2e-smoke.yml');
    const fullWorkflow = read('.github/workflows/e2e-full.yml');

    for (const [workflow, suiteCommand] of [[smokeWorkflow, 'npm run e2e:ios:smoke'], [fullWorkflow, 'npm run e2e:ios']] as const) {
      expect(workflow).toContain('runs-on: macos-26');
      expect(workflow).toContain('npm ci');
      expect(workflow).toContain('npx expo prebuild --platform ios --no-install');
      expect(workflow).toContain('pod install --project-directory=ios');
      expect(workflow).toContain('actions/cache@v4');
      expect(workflow).toContain('ios/Pods');
      expect(workflow).toContain('ios/Podfile.lock');
      expect(workflow).not.toContain('restore-keys:');
      expect(workflow).toContain('npm run e2e:build:ios');
      expect(workflow).toContain('node scripts/e2e-prepare-ios-simulator.cjs');
      expect(workflow).toContain(suiteCommand);
      expect(workflow).toContain('Collect ');
      expect(workflow).toContain('ci-artifacts/timing');
      expect(workflow).toContain("find \"$timing_dir\" -type f -name '*.json'");
      const uploadPath = workflow.slice(workflow.lastIndexOf('path: |'));
      expect(uploadPath).not.toContain('.scratch/detox-e2e-performance/measurements/ci-');
      expect(workflow).toContain('actions/upload-artifact@v4');
      expect(workflow).toContain('if: always()');
      expect(workflow).toContain('retention-days:');

      expect(workflow.indexOf('npm ci')).toBeLessThan(workflow.indexOf('npx expo prebuild'));
      expect(workflow.indexOf('npx expo prebuild')).toBeLessThan(workflow.indexOf('pod install'));
      expect(workflow.indexOf('npm run e2e:build:ios')).toBeLessThan(workflow.indexOf(suiteCommand));
      expect(workflow.indexOf('node scripts/e2e-prepare-ios-simulator.cjs')).toBeLessThan(workflow.indexOf(suiteCommand));
    }

    expect(smokeWorkflow).toContain('timeout-minutes: 40');
    expect(smokeWorkflow).toContain('workflow_dispatch:');
    expect(smokeWorkflow).not.toContain('pull_request:');
    expect(fullWorkflow).not.toContain('pull_request:');
    expect(fullWorkflow).toContain('schedule:');
    expect(fullWorkflow).toContain('workflow_dispatch:');
    expect(read('.github/workflows/ci-validation.yml')).not.toContain('e2e:ios');
    expect(read('.github/workflows/staging-build.yml')).not.toContain('e2e:ios');
    expect(read('.github/workflows/production-build.yml')).not.toContain('e2e:ios');
  });
});
