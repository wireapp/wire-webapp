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

import {isEmptyArray, isUndefined} from '@sindresorhus/is';
import type {Result} from 'true-myth';
import {match, P} from 'ts-pattern';
import {z} from 'zod';

import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';

import {pullRequestReleaseImpactLabels} from '../releaseMetadata/pullRequestReleaseImpact.ts';
import {readHostedProductionTagCommitFromGit} from '../releaseMetadata/webappReleaseEligibilityGit.ts';
import {compareWebAppVersions} from '../releaseMetadata/webappVersion.ts';
import {
  createWebAppVersionSynchronizationBranchName,
  createWebAppVersionSynchronizationPullRequestBody,
  createWebAppVersionSynchronizationPullRequestTitle,
  createWebAppVersionSynchronizationRequest,
  resolveWebAppVersionSynchronizationState,
} from '../releaseMetadata/webappVersionSynchronization.ts';

const maximumOutputBytes = 16_777_216;
const lockfileVersion = 3;
const author = 'otto-the-bot';
const email = '8736538+otto-the-bot@users.noreply.github.com';
const label = pullRequestReleaseImpactLabels.none;
const supportedImpactLabels: readonly string[] = Object.values(pullRequestReleaseImpactLabels);
const packageFiles = ['package-lock.json', 'package.json'];
const pullRequestSchema = z.object({
  author: z.object({login: z.string()}),
  baseRefName: z.string(),
  headRefName: z.string(),
  isCrossRepository: z.boolean(),
  body: z.string(),
  title: z.string(),
  labels: z.array(z.object({name: z.string()})),
  mergedAt: z.string().nullable(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  number: z.number().int().positive(),
  url: z.string().url(),
});
type PullRequest = z.infer<typeof pullRequestSchema>;
type BranchPreparationOutcome = 'created' | 'recovered';
type SynchronizationOutcome = {
  readonly action: BranchPreparationOutcome | 'already-open' | 'already-merged';
  readonly pull_request_number: number;
  readonly pull_request_url: string;
};

function requireSuccess<Value>(result: Result<Value, Error>): Value {
  if (result.isErr) {
    throw result.error;
  }

  return result.value;
}

function run(command: string, commandArguments: readonly string[]): string {
  return execFileSync(command, commandArguments, {
    encoding: 'utf8',
    maxBuffer: maximumOutputBytes,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function git(...command: string[]): string {
  return run('git', [
    '-c',
    'credential.helper=',
    '-c',
    'credential.https://github.com.helper=!gh auth git-credential',
    ...command,
  ]);
}

function listPullRequests(branch: string): Map<number, PullRequest> {
  const fields = Object.keys(pullRequestSchema.shape).join(',');
  const pullRequests = new Map<number, PullRequest>();
  // Search preserves historical records. Head lookup covers a new PR before search indexing.
  for (const filter of [
    ['--state', 'all', '--search', 'in:body "wire-webapp-version-sync:semver"'],
    ['--state', 'open'],
    ['--state', 'all', '--head', branch],
  ]) {
    const output = run('gh', ['pr', 'list', '--limit', '1000', '--json', fields, ...filter]);
    for (const pullRequest of pullRequestSchema.array().parse(JSON.parse(output))) {
      pullRequests.set(pullRequest.number, pullRequest);
    }
  }

  return pullRequests;
}

function reconcilePullRequest(pullRequest: PullRequest): SynchronizationOutcome {
  if (pullRequest.author.login !== author) {
    throw new Error('Expected an Otto synchronization pull request');
  }
  if (pullRequest.isCrossRepository) {
    throw new Error('Refusing to reuse a fork branch');
  }
  const merged = pullRequest.state === 'MERGED';
  if (merged === false) {
    const impacts = pullRequest.labels.filter(item => {
      return supportedImpactLabels.includes(item.name);
    });
    const hasConflictingImpactLabel = impacts.some(item => {
      return item.name !== label;
    });

    if (hasConflictingImpactLabel) {
      throw new Error('Conflicting SemVer label on synchronization pull request');
    }
    if (isEmptyArray(impacts)) {
      run('gh', ['pr', 'edit', String(pullRequest.number), '--add-label', label]);
    }
  }

  return {
    action: merged ? 'already-merged' : 'already-open',
    pull_request_number: pullRequest.number,
    pull_request_url: pullRequest.url,
  };
}

const manifestSchema = z.looseObject({version: z.string()});
const lockfileSchema = manifestSchema.extend({
  lockfileVersion: z.literal(lockfileVersion),
  packages: z.looseObject({'': manifestSchema}),
});

type RootPackageDocuments = {
  readonly manifest: z.infer<typeof manifestSchema>;
  readonly lockfile: z.infer<typeof lockfileSchema>;
};

function readPackages(revision: string): RootPackageDocuments {
  function read(file: string): unknown {
    return JSON.parse(revision === '' ? readFileSync(file, 'utf8') : git('show', `${revision}:${file}`));
  }

  const manifest = manifestSchema.parse(read('package.json'));
  const lockfile = lockfileSchema.parse(read('package-lock.json'));
  const hasMismatchedLockfileVersion = [lockfile.version, lockfile.packages[''].version].some(version => {
    return version !== manifest.version;
  });

  if (hasMismatchedLockfileVersion) {
    throw new Error('Root package versions disagree');
  }

  return {manifest, lockfile};
}

function requireUpgrade(revision: string, version: string): void {
  const current = readPackages(revision).manifest.version;
  if (requireSuccess(compareWebAppVersions(version, current)) <= 0) {
    throw new Error(`Expected a version newer than ${current}, received ${version}`);
  }
}

function requireCurrentMainUnchanged(): void {
  const remoteMainReference = 'refs/heads/main';
  const localMainCommit = git('rev-parse', 'refs/remotes/origin/main');
  const remoteMain = git('ls-remote', '--heads', 'origin', remoteMainReference);
  if (remoteMain !== `${localMainCommit}\t${remoteMainReference}`) {
    throw new Error('Main advanced during package version synchronization');
  }
}

type VersionChange = {readonly base: string; readonly target: string; readonly version: string};

function verifyVersionChange(options: VersionChange): void {
  const {base, target, version} = options;
  const changed = git('diff', '--name-only', base, ...(target === '' ? [] : [target]));
  if (changed !== packageFiles.join('\n')) {
    throw new Error('Expected changes to exactly package.json and package-lock.json');
  }

  const expected = readPackages(base);
  expected.manifest.version = version;
  expected.lockfile.version = version;
  expected.lockfile.packages[''].version = version;
  if (isDeepStrictEqual(readPackages(target), expected) === false) {
    throw new Error('Unexpected package metadata changes');
  }
}

type BranchOptions = {readonly branch: string; readonly version: string; readonly title: string};

function prepareBranch(options: BranchOptions): BranchPreparationOutcome {
  const {branch, version, title} = options;
  git('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main');
  requireUpgrade('origin/main', version);
  const remoteRef = `refs/heads/${branch}`;
  if (git('ls-remote', '--heads', 'origin', remoteRef) !== '') {
    git('fetch', '--no-tags', 'origin', remoteRef);
    const parent = git('show', '-s', '--format=%P', 'FETCH_HEAD');
    if (/^[0-9a-f]{40}$/u.test(parent) === false) {
      throw new Error('Expected a single-parent synchronization commit');
    }
    git('merge-base', '--is-ancestor', parent, 'origin/main');
    if (git('show', '-s', '--format=%an <%ae>', 'FETCH_HEAD') !== `${author} <${email}>`) {
      throw new Error('Unexpected synchronization commit author');
    }
    requireUpgrade(parent, version);
    verifyVersionChange({base: parent, target: 'FETCH_HEAD', version});

    return 'recovered';
  }

  if (git('status', '--porcelain', '--untracked-files=no') !== '') {
    throw new Error('Expected a clean checkout before updating package versions');
  }
  git('switch', '-c', branch, 'origin/main');
  run('npm', ['version', version, '--no-git-tag-version', '--ignore-scripts']);
  verifyVersionChange({base: 'HEAD', target: '', version});
  git('add', '--', ...packageFiles);
  git('-c', `user.name=${author}`, '-c', `user.email=${email}`, 'commit', '-m', title);
  requireCurrentMainUnchanged();
  git('push', 'origin', `HEAD:${remoteRef}`);

  return 'created';
}

async function synchronize(productionTag: string): Promise<void> {
  const request = requireSuccess(createWebAppVersionSynchronizationRequest(productionTag));
  const hostedCommit = await readHostedProductionTagCommitFromGit({
    tagName: request.productionTagName,
    async executeGitCommand(commandArguments) {
      return execFileSync('git', [...commandArguments], {encoding: 'utf8'});
    },
  }).toPromise();
  requireSuccess(hostedCommit);

  const version = request.webAppVersion;
  const branch = requireSuccess(createWebAppVersionSynchronizationBranchName(version));
  if (run('gh', ['api', 'user', '--jq', '.login']) !== author) {
    throw new Error('Expected Otto credentials');
  }

  const records = listPullRequests(branch);
  const inspection = requireSuccess(
    resolveWebAppVersionSynchronizationState({
      request,
      pullRequests: [...records.values()].map(record => {
        return {
          ...record,
          state: record.state === 'OPEN' ? 'open' : 'closed',
          baseBranch: record.baseRefName,
          headBranch: record.headRefName,
        };
      }),
    }),
  );
  const outcome = match(inspection)
    .returnType<SynchronizationOutcome>()
    .with({kind: P.union('matching-open', 'matching-merged')}, existingInspection => {
      const existing = records.get(existingInspection.pullRequestNumber);
      if (isUndefined(existing)) {
        throw new Error('Missing synchronization pull request');
      }

      return reconcilePullRequest(existing);
    })
    .with({kind: 'available'}, () => {
      const title = requireSuccess(createWebAppVersionSynchronizationPullRequestTitle(version));
      const body = requireSuccess(createWebAppVersionSynchronizationPullRequestBody(productionTag));
      const action = prepareBranch({branch, version, title});
      requireCurrentMainUnchanged();
      const url = run('gh', [
        'pr',
        'create',
        '--base',
        'main',
        '--head',
        branch,
        '--title',
        title,
        '--body',
        body,
        '--label',
        label,
      ]);
      const number = z.coerce
        .number()
        .int()
        .positive()
        .parse(url.match(/\/pull\/(\d+)$/u)?.at(1));

      return {action, pull_request_number: number, pull_request_url: url};
    })
    .with({kind: 'blocked-by-previous-unresolved'}, blockedInspection => {
      throw new Error(
        `Cannot synchronize ${version}: ${blockedInspection.blockingSynchronizationState} synchronization for ${blockedInspection.blockingWebAppVersion} at ${blockedInspection.pullRequestUrl}`,
      );
    })
    .with({kind: 'closed-without-merge'}, closedInspection => {
      throw new Error(`Cannot synchronize ${version}: ${closedInspection.pullRequestUrl}`);
    })
    .with({kind: 'conflict'}, conflictingInspection => {
      throw new Error(`Cannot synchronize ${version}: ${conflictingInspection.reason}`);
    })
    .exhaustive();

  process.stdout.write(`${JSON.stringify({...outcome, version, branch_name: branch})}\n`);
}

try {
  const environment = z.object({GH_TOKEN: z.string().min(1), GITHUB_REPOSITORY: z.string().min(1)}).parse(process.env);
  process.env.GH_REPO = environment.GITHUB_REPOSITORY;
  const [, , productionTag] = process.argv;
  await synchronize(z.string().parse(productionTag));
} catch (error: unknown) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Synchronization failed'}\n`);
  process.exitCode = 1;
}
