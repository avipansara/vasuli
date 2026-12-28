#!/usr/bin/env node
// Runs the Postgres regression suites in supabase/tests against a LOCAL
// Supabase database, after applying supabase/pending_migrations.
//
// Balance, settlement and access rules live in Postgres, so these suites are
// the tests for them. Each suite runs in its own transaction and rolls back.
// A suite line `-- @include <path from the repo root>` is replaced by that file.
//
// Usage (on a fresh local stack; pending migrations are applied each run):
//   npx supabase start           # or `npx supabase db reset` to start clean
//   npm run test:db
//
// Connection: SQL_TEST_DATABASE_URL, else `supabase status` DB_URL. Uses
// `psql` when installed, otherwise `docker exec` into the local database
// container (SQL_TEST_DB_CONTAINER, default supabase_db_<project_id>).
// Refuses any host that is not local.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PENDING_DIR = path.join(ROOT, 'supabase/pending_migrations');
const TESTS_DIR = path.join(ROOT, 'supabase/tests');

function localDatabaseUrl() {
  if (process.env.SQL_TEST_DATABASE_URL) return process.env.SQL_TEST_DATABASE_URL;
  const output = execFileSync('npx', ['supabase', 'status', '-o', 'env'], { cwd: ROOT, encoding: 'utf8' });
  const match = output.match(/^DB_URL="?([^"\n]+)"?$/m);
  if (!match) throw new Error('Could not read DB_URL from `supabase status`. Is the local stack running?');
  return match[1];
}

function assertLocal(url) {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1', 'db', 'host.docker.internal'].includes(host)) {
    throw new Error(`Refusing to run SQL tests against non-local host ${host}`);
  }
}

function hasPsql() {
  return spawnSync('psql', ['--version'], { stdio: 'ignore' }).status === 0;
}

function projectId() {
  const config = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');
  return config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1] ?? path.basename(ROOT);
}

function makeRunner(url) {
  if (hasPsql()) {
    return sql => spawnSync('psql', [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' });
  }
  const container = process.env.SQL_TEST_DB_CONTAINER || `supabase_db_${projectId()}`;
  return sql => spawnSync(
    'docker',
    ['exec', '-i', container, 'psql', '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8' },
  );
}

function sqlFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
}

/** Replaces each `-- @include <path>` line with that file; throws if it is missing. */
function expandIncludes(sql) {
  return sql.replace(/^-- @include[ \t]+(.+)$/gm, (_, file) => expandIncludes(fs.readFileSync(path.join(ROOT, file.trim()), 'utf8')));
}

/** pgTAP failures and plan mismatches. psql indents query output, so leading space is allowed. */
function tapFailureLines(stdout) {
  return stdout.split('\n').map(line => line.trim()).filter(line => /^(not ok\b|# Looks like you)/.test(line));
}

function main() {
  const url = localDatabaseUrl();
  assertLocal(url);
  const run = makeRunner(url);

  const setup = run('CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;');
  if (setup.status !== 0) throw new Error(`Could not install pgtap:\n${setup.stderr}`);

  for (const file of sqlFiles(PENDING_DIR)) {
    const result = run(`BEGIN;\n${fs.readFileSync(path.join(PENDING_DIR, file), 'utf8')}\nCOMMIT;\n`);
    if (result.status !== 0) {
      console.error(`Pending migration ${file} failed:\n${result.stderr}`);
      process.exit(1);
    }
    console.log(`applied ${file}`);
  }

  const failures = [];
  for (const file of sqlFiles(TESTS_DIR)) {
    const sql = `SET search_path TO public, extensions;\n${expandIncludes(fs.readFileSync(path.join(TESTS_DIR, file), 'utf8'))}`;
    const result = run(sql);
    const tapFailures = tapFailureLines(result.stdout || '');
    if (result.status !== 0 || tapFailures.length > 0) {
      failures.push(file);
      console.error(`FAIL ${file}`);
      for (const line of tapFailures) console.error(`  ${line}`);
      const errors = (result.stderr || '').split('\n').filter(line => /ERROR|DETAIL|CONTEXT/.test(line));
      for (const line of errors.slice(0, 6)) console.error(`  ${line}`);
    } else {
      console.log(`PASS ${file}`);
    }
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} SQL suite(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll SQL suites passed.');
}

if (require.main === module) main();

module.exports = { expandIncludes, tapFailureLines };
