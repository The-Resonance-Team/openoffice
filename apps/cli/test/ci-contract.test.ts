import { describe, expect, test } from 'bun:test';
import { parse } from 'bun:yaml';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Job = { 'timeout-minutes'?: number; uses?: string };
type Workflow = {
  jobs?: Record<string, Job>;
  permissions?: { contents?: string };
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  on?: Record<string, unknown>;
};

const DIR = join(import.meta.dir, '../../../.github/workflows');
const workflowFiles = readdirSync(DIR).filter((f) => f.endsWith('.yml'));

const EXPECTED_TIMEOUTS: Record<string, Record<string, number>> = {
  'build.yml': { 'build-release': 60 },
  'cd.yml': { 'build-push': 20, deploy: 15 },
  'ci.yml': { typecheck: 10, lint: 10, 'build-web': 10, unit: 15, coverage: 15, e2e: 20 },
  'close-issues.yml': { close: 15 },
  'close-prs.yml': { close: 240 },
  'compliance-close.yml': { 'close-non-compliant': 15 },
  'containers.yml': { build: 15 },
  'deploy.yml': { deploy: 15 },
  'docs-locale-sync.yml': { 'sync-locales': 15 },
  'docs-update.yml': { 'update-docs': 15 },
  'duplicate-issues.yml': { 'check-duplicates': 15, 'recheck-compliance': 15 },
  'generate.yml': { generate: 15 },
  'nix-eval.yml': { 'nix-eval': 15 },
  'nix-hashes.yml': { 'compute-hash': 15, 'update-hashes': 15 },
  'notify-discord.yml': { notify: 15 },
  'opencode.yml': { review: 20, comment: 20 },
  'pr-management.yml': { 'check-duplicates': 15, 'add-contributor-label': 15 },
  'pr-standards.yml': { 'check-standards': 15, 'check-compliance': 15 },
  'publish-github-action.yml': { publish: 15 },
  'publish-vscode.yml': { publish: 15 },
  'publish.yml': { version: 15, 'build-cli': 15, 'sign-cli-windows': 15, 'build-electron': 15, publish: 15 },
  'release-github-action.yml': { release: 15 },
  'release.yml': { release: 10 },
  'review.yml': { 'check-guidelines': 15 },
  'stats.yml': { stats: 15 },
  'storybook.yml': { build: 15 },
  'test.yml': { unit: 15, e2e: 15 },
  'triage.yml': { triage: 5 },
  'typecheck.yml': { typecheck: 15 },
  'unlock.yml': { unlock: 15 },
};

function raw(file: string): string {
  return readFileSync(`${DIR}/${file}`, 'utf8');
}

function workflow(file: string): Workflow {
  return parse(raw(file)) as Workflow;
}

describe('CI contract', () => {
  test('every job has the agreed timeout-minutes budget', () => {
    for (const [file, budgets] of Object.entries(EXPECTED_TIMEOUTS)) {
      const jobs = workflow(file).jobs ?? {};
      for (const [name, budget] of Object.entries(budgets)) {
        expect(jobs[name]?.['timeout-minutes'], `${file}:${name}`).toBe(budget);
      }
    }
  });

  test('the timeout budget map covers every workflow job', () => {
    for (const file of workflowFiles) {
      const jobs = workflow(file).jobs ?? {};
      expect(Object.keys(jobs).length, file).toBeGreaterThan(0);
      for (const [name, job] of Object.entries(jobs)) {
        // Reusable workflow calls cannot carry timeout-minutes; the called workflow bounds its own jobs.
        if (job?.uses) continue;
        expect(EXPECTED_TIMEOUTS[file]?.[name], `${file}:${name}`).toBeDefined();
      }
    }
  });

  test('ci.yml grants the minimum workflow permission (contents: read)', () => {
    expect(workflow('ci.yml').permissions?.contents).toBe('read');
  });

  test('release.yml serializes releases (no cancel) and hands off to build.yml via workflow_dispatch', () => {
    const concurrency = workflow('release.yml').concurrency;
    expect(concurrency?.group).toBeTruthy();
    expect(concurrency?.['cancel-in-progress']).not.toBe(true);
    expect(raw('release.yml')).toContain('gh workflow run build.yml');
  });

  test('build.yml is dispatchable and derives the version from the dispatch input or tag ref', () => {
    expect(workflow('build.yml').on?.workflow_dispatch).toBeTruthy();
    const text = raw('build.yml');
    expect(text).toContain('inputs.version');
    expect(text).toContain('github.ref_name');
  });

  test('actions/checkout is pinned to a single major version across workflows', () => {
    const majors = workflowFiles
      .map((f) => raw(f).match(/actions\/checkout@v(\d+)/)?.[1])
      .filter(Boolean);
    expect(majors.length).toBeGreaterThan(0);
    expect(new Set(majors).size).toBe(1);
  });
});
