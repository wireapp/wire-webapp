/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import type {SpawnSyncReturns} from 'node:child_process';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {describe, expect, it, onTestFinished} from 'vitest';

const branch = 'webapp-version-1.6.0';
const marker = '<!-- wire-webapp-version-sync:semver production-tag=v1.6.0 version=1.6.0 -->';
const pullRequestUrl = 'https://github.com/wireapp/wire-webapp/pull/23540';

function createRepository(version = '1.5.0'): string {
  const directory = mkdtempSync(join(tmpdir(), 'webapp-synchronization-'));
  onTestFinished(() => {
    rmSync(directory, {force: true, recursive: true});
  });
  const repository = join(directory, 'checkout');
  const remote = join(directory, 'origin.git');
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', remote]);
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', repository]);
  git(repository, 'remote', 'add', 'origin', remote);
  git(repository, 'config', 'user.name', 'Test Author');
  git(repository, 'config', 'user.email', 'test@example.invalid');
  const manifest = {name: 'application', version, private: true, scripts: {version: 'exit 1'}};
  const lockfile = {
    name: manifest.name,
    version,
    lockfileVersion: 3,
    packages: {'': {name: manifest.name, version}, 'node_modules/example': {version: '1.0.0', integrity: 'unchanged'}},
  };
  writeFileSync(join(repository, 'package.json'), JSON.stringify(manifest, undefined, 2) + '\n');
  writeFileSync(join(repository, 'package-lock.json'), JSON.stringify(lockfile, undefined, 2) + '\n');
  git(repository, 'add', 'package.json', 'package-lock.json');
  git(repository, 'commit', '-qm', 'Initial package');
  git(repository, 'tag', '-a', 'v1.6.0', '-m', 'Release v1.6.0');
  git(repository, 'push', '-q', 'origin', 'main', 'v1.6.0');
  writeFileSync(join(directory, 'mutations'), '');
  writeFileSync(join(directory, 'gh'), githubStub, {mode: 0o755});

  return repository;
}

function addCustomerMaintenanceTag(repository: string): void {
  const commitSha = git(repository, 'rev-parse', 'HEAD');
  git(
    repository,
    'tag',
    '-a',
    'v1.2.2',
    '-m',
    [
      'Release: v1.2.2',
      'Release kind: maintenance',
      'Release track: release/1.2',
      'Application version: 1.2.2',
      'Maintenance line key: v1.2.1-track',
      'Source Production tag: v1.2.1',
      `Maintenance commit: ${commitSha}`,
      'Maintenance validation: passed',
      'Source workflow run ID: 123',
      'Distribution artifact: maintenance-distribution-v1.2.2-1',
      `Distribution archive SHA-256: ${'a'.repeat(64)}`,
      `EBS artifact SHA-256: ${'b'.repeat(64)}`,
      'Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/123',
      'Dispatch reason: Direct validation test',
    ].join('\n'),
  );
}

function git(repository: string, ...command: string[]): string {
  return execFileSync('git', command, {
    cwd: repository,
    encoding: 'utf8',
    env: {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file'},
  }).trim();
}

const githubStub = `#!/usr/bin/env bash
set -eu
cd "$FIXTURE"
test "$GH_TOKEN" = test-token
echo "$*" >> gh-calls
case "$1 $2" in
  'api user') echo "$BOT_LOGIN" ;;
  'pr list')
    case " $* " in
      *' --search '*) echo "$PULL_REQUESTS_BY_SEARCH" ;;
      *' --head '*) echo "$PULL_REQUESTS_BY_HEAD" ;;
      *' --state open '*) echo "$PULL_REQUESTS_OPEN" ;;
      *) echo '[]' ;;
    esac ;;
  'pr create')
    shift 2
    while (( $# )); do
      case "$1" in
        --base) test "$2" = main; base=true ;;
        --head) test "$2" = webapp-version-1.6.0; head=true ;;
        --title) test "$2" = 'Update WebApp version to 1.6.0'; title=true ;;
        --body) echo "$2" > body ;;
        --body-file) cat "$2" > body ;;
        --label) test "$2" = semver:none; label=true ;;
      esac
      shift 2
    done
    test "$base$head$title$label" = truetruetruetrue
    echo create >> mutations
    test -z "$FAIL_CREATE"
    echo '${pullRequestUrl}' ;;
  'pr edit')
    echo "$*" >> mutations ;;
  *) echo "Unexpected gh call: $*" >&2; exit 1 ;;
esac
`;

function synchronize(repository: string, options: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> {
  const {productionTag = 'v1.6.0', ...environment} = options;
  const directory = resolve(repository, '..');
  const command = resolve('tools/releaseCli/webappVersionSynchronization.ts');

  return spawnSync(process.execPath, [command, productionTag], {
    cwd: repository,
    encoding: 'utf8',
    env: {
      PATH: directory + ':' + process.env.PATH,
      HOME: directory,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_ALLOW_PROTOCOL: 'file',
      GH_TOKEN: 'test-token',
      GITHUB_REPOSITORY: 'wireapp/wire-webapp',
      GITHUB_WORKSPACE: repository,
      FIXTURE: directory,
      PULL_REQUESTS_BY_HEAD: '[]',
      PULL_REQUESTS_BY_SEARCH: '[]',
      PULL_REQUESTS_OPEN: '[]',
      BOT_LOGIN: 'otto-the-bot',
      FAIL_CREATE: '',
      ...environment,
    },
  });
}

describe('Package version synchronization', () => {
  const existingPullRequest = {
    author: {login: 'otto-the-bot'},
    baseRefName: 'main',
    headRefName: branch,
    isCrossRepository: false,
    body: 'Production tag: v1.6.0\nWebApp package version: 1.6.0\n\n' + marker,
    title: 'Update WebApp version to 1.6.0',
    labels: [{name: 'semver:none'}],
    mergedAt: null,
    number: 23540,
    state: 'OPEN',
    url: pullRequestUrl,
  };

  it.each([
    {state: 'OPEN', expectedAction: 'already-open', mergedAt: null},
    {state: 'MERGED', expectedAction: 'already-merged', mergedAt: '2026-12-17T06:49:26Z'},
  ])('reuses the $state Otto PR without another mutation', scenario => {
    const repository = createRepository();
    const pullRequest = {...existingPullRequest, state: scenario.state, mergedAt: scenario.mergedAt};
    const result = synchronize(repository, {PULL_REQUESTS_BY_HEAD: JSON.stringify([pullRequest])});

    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({action: scenario.expectedAction, pull_request_number: 23540});
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });

  it.each([
    {
      productionTag: 'v9.9.9',
      error: 'Unable to verify WebApp release tag v9.9.9',
    },
    {
      productionTag: 'v1.2.2',
      error: 'Release line tag v1.2.2 is not eligible for hosted Production',
    },
    {
      productionTag: 'v1.2.3',
      error: 'Missing or inconsistent release annotation on v1.2.3',
    },
  ])('rejects $productionTag before attempting GitHub or repository mutations', scenario => {
    const repository = createRepository('1.2.1');
    if (scenario.productionTag === 'v1.2.2') {
      addCustomerMaintenanceTag(repository);
    }
    if (scenario.productionTag === 'v1.2.3') {
      git(repository, 'tag', '-a', 'v1.2.3', '--cleanup=verbatim', '-m', 'Release: v1.2.3\nRelease kind: production ');
    }

    const referencesBefore = git(repository, 'show-ref', '--head');
    const remoteReferencesBefore = git(repository, 'ls-remote', 'origin');
    const result = synchronize(repository, {productionTag: scenario.productionTag});

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(scenario.error);
    expect(existsSync(join(repository, '../gh-calls'))).toBe(false);
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
    expect(git(repository, 'show-ref', '--head')).toBe(referencesBefore);
    expect(git(repository, 'ls-remote', 'origin')).toBe(remoteReferencesBefore);
    expect(git(repository, 'status', '--porcelain')).toBe('');
  });

  it('restores a missing semver:none label without opening another PR', () => {
    const repository = createRepository();
    const pullRequest = {...existingPullRequest, labels: [{name: 'other'}]};
    const result = synchronize(repository, {PULL_REQUESTS_BY_HEAD: JSON.stringify([pullRequest])});

    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toMatch(/^pr edit 23540 .*--add-label semver:none/);
  });

  it.each([
    {reason: 'conflicting release impact', changes: {labels: [{name: 'semver:major'}]}},
    {reason: 'closed without merging', changes: {state: 'CLOSED'}},
    {reason: 'invalid marker', changes: {body: marker.replace('version=1.6.0', 'version=1.7.0')}},
    {reason: 'another author', changes: {author: {login: 'other'}}},
    {reason: 'forked head', changes: {isCrossRepository: true}},
    {
      reason: 'competing version',
      changes: {headRefName: 'webapp-version-1.5.0', body: marker.replaceAll('1.6.0', '1.5.0')},
    },
  ])('leaves PRs untouched on $reason', scenario => {
    const repository = createRepository();
    const pullRequest = {...existingPullRequest, ...scenario.changes};
    const queryResults = {
      PULL_REQUESTS_BY_HEAD: ['invalid marker', 'competing version'].includes(scenario.reason)
        ? '[]'
        : JSON.stringify([pullRequest]),
      PULL_REQUESTS_BY_SEARCH: scenario.reason === 'invalid marker' ? JSON.stringify([pullRequest]) : '[]',
      PULL_REQUESTS_OPEN: scenario.reason === 'competing version' ? JSON.stringify([pullRequest]) : '[]',
    };
    const result = synchronize(repository, queryResults);

    expect(result.status).not.toBe(0);
    if (['closed without merging', 'competing version'].includes(scenario.reason)) {
      expect(result.stderr).toContain(pullRequestUrl);
    }
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
    expect(git(repository, 'branch', '-r', '--list', 'origin/' + branch)).toBe('');
  });

  it.each(['1.5.0', '1.2.0'])('opens one Otto PR updating only the three root version fields from %s', version => {
    const repository = createRepository(version);
    const result = synchronize(repository);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      version: '1.6.0',
      action: 'created',
      branch_name: branch,
      pull_request_number: 23540,
      pull_request_url: pullRequestUrl,
    });
    const target = 'origin/' + branch;
    expect(git(repository, 'rev-parse', target + '^')).toBe(git(repository, 'rev-parse', 'origin/main'));
    expect(git(repository, 'log', '-1', '--format=%an <%ae> %s', target)).toBe(
      'otto-the-bot <8736538+otto-the-bot@users.noreply.github.com> Update WebApp version to 1.6.0',
    );
    expect(git(repository, 'diff', '--name-only', 'origin/main', target)).toBe('package-lock.json\npackage.json');
    for (const file of ['package.json', 'package-lock.json']) {
      const original = git(repository, 'show', 'origin/main:' + file);
      expect(git(repository, 'show', target + ':' + file)).toBe(
        original.replaceAll('"version": "' + version + '"', '"version": "1.6.0"'),
      );
    }
    expect(git(repository, 'tag', '--list')).toBe('v1.6.0');
    expect(readFileSync(join(repository, '../body'), 'utf8')).toContain(marker);
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('create\n');
  });

  it.each(['1.6.0', '1.7.0'])('refuses to create an unrecorded update from %s', version => {
    const repository = createRepository(version);
    const result = synchronize(repository);
    expect(result.status).not.toBe(0);
    expect(git(repository, 'branch', '-r', '--list', 'origin/' + branch)).toBe('');
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });

  it('resumes a failed PR creation without replacing the pushed commit', () => {
    const repository = createRepository();
    expect(synchronize(repository, {FAIL_CREATE: 'yes'}).status).not.toBe(0);
    const original = git(repository, 'rev-parse', 'origin/' + branch);
    const checkout = join(repository, '../retry');
    git(repository, 'clone', '--quiet', join(repository, '../origin.git'), checkout);
    git(checkout, 'config', 'user.name', 'Test Author');
    git(checkout, 'config', 'user.email', 'test@example.invalid');
    writeFileSync(join(checkout, 'README.md'), 'New main');
    git(checkout, 'add', 'README.md');
    git(checkout, 'commit', '-qm', 'Advance main');
    git(checkout, 'push', '-q', 'origin', 'main');
    const retry = synchronize(checkout);
    expect(retry.status, retry.stderr).toBe(0);
    expect(JSON.parse(retry.stdout)).toMatchObject({action: 'recovered'});
    expect(git(checkout, 'rev-parse', 'origin/' + branch)).toBe(original);
  });

  it('refuses to push when main advances while npm updates package versions', () => {
    const repository = createRepository();
    const npmExecutable = execFileSync('which', ['npm'], {encoding: 'utf8'}).trim();
    const npmUpdate = `#!/usr/bin/env node
const {execFileSync} = require('node:child_process');
const {writeFileSync} = require('node:fs');
const npmExecutable = ${JSON.stringify(npmExecutable)};
execFileSync(npmExecutable, ['version', '1.6.0', '--no-git-tag-version', '--ignore-scripts'], {cwd: process.cwd()});
const fixture = process.env.FIXTURE;
const mainCheckout = fixture + '/advanced-main';
const remote = fixture + '/origin.git';
execFileSync('git', ['clone', '--quiet', remote, mainCheckout]);
execFileSync('git', ['-C', mainCheckout, 'config', 'user.name', 'Test Author']);
execFileSync('git', ['-C', mainCheckout, 'config', 'user.email', 'test@example.invalid']);
writeFileSync(mainCheckout + '/README.md', 'main advanced while npm ran');
execFileSync('git', ['-C', mainCheckout, 'add', 'README.md']);
execFileSync('git', ['-C', mainCheckout, 'commit', '-qm', 'Advance main during package update']);
execFileSync('git', ['-C', mainCheckout, 'push', '-q', 'origin', 'main']);
`;
    writeFileSync(join(repository, '../npm'), npmUpdate, {mode: 0o755});

    const result = synchronize(repository);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Main advanced during package version synchronization');
    expect(git(repository, 'branch', '-r', '--list', 'origin/' + branch)).toBe('');
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });

  it('refuses a conflicting existing branch without changing it', () => {
    const repository = createRepository();
    writeFileSync(join(repository, 'other'), 'unrelated');
    git(repository, 'add', 'other');
    git(repository, 'commit', '-qm', 'Unrelated change');
    git(repository, 'push', '-q', 'origin', 'HEAD:refs/heads/' + branch);
    const original = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'switch', '--detach', 'origin/main');
    expect(synchronize(repository).status).not.toBe(0);
    expect(git(repository, 'rev-parse', 'origin/' + branch)).toBe(original);
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });

  it('refuses to publish under another GitHub identity', () => {
    const repository = createRepository();
    expect(synchronize(repository, {BOT_LOGIN: 'other'}).status).not.toBe(0);
    expect(git(repository, 'branch', '-r', '--list', 'origin/' + branch)).toBe('');
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });

  it.each(['missing lockfile update', 'changed dependency integrity'])('rejects npm output with %s', failure => {
    const repository = createRepository();
    const update = `#!/usr/bin/env node
const fs = require('node:fs');
const manifest = require(process.cwd() + '/package.json');
fs.writeFileSync('package.json', JSON.stringify({...manifest, version: '1.6.0'}));
if ('${failure}' === 'changed dependency integrity') {
  const lock = require(process.cwd() + '/package-lock.json');
  lock.version = lock.packages[''].version = '1.6.0';
  lock.packages['node_modules/example'].integrity = 'unexpected';
  fs.writeFileSync('package-lock.json', JSON.stringify(lock));
}
`;
    writeFileSync(join(repository, '../npm'), update, {mode: 0o755});
    expect(synchronize(repository).status).not.toBe(0);
    expect(git(repository, 'branch', '-r', '--list', 'origin/' + branch)).toBe('');
    expect(readFileSync(join(repository, '../mutations'), 'utf8')).toBe('');
  });
});
