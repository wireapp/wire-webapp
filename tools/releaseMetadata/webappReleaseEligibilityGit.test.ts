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

import nodeAssert from 'node:assert';

import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {readHostedProductionTagCommitFromGit} from './webappReleaseEligibilityGit.ts';
import type {ExecuteWebAppReleaseGitCommand} from './webappReleaseHistoryGit.ts';
import {describe, expect, it} from 'vitest';

type TemporaryGitRepository = {
  readonly directoryPath: string;
  readonly commitSha: string;
  readonly executeGitCommand: ExecuteWebAppReleaseGitCommand;
};

type RunGitCommandOptions = {
  readonly commandArguments: readonly string[];
  readonly directoryPath: string;
};

function runGitCommand(options: RunGitCommandOptions): string {
  return execFileSync('git', [...options.commandArguments], {
    cwd: options.directoryPath,
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

function createTemporaryGitRepository(): TemporaryGitRepository {
  const directoryPath = mkdtempSync(join(tmpdir(), 'wire-webapp-release-eligibility-'));
  runGitCommand({commandArguments: ['init', '--quiet'], directoryPath});
  runGitCommand({commandArguments: ['config', 'user.name', 'Release Test'], directoryPath});
  runGitCommand({commandArguments: ['config', 'user.email', 'release-test@example.invalid'], directoryPath});
  runGitCommand({commandArguments: ['config', 'commit.gpgsign', 'false'], directoryPath});
  runGitCommand({commandArguments: ['config', 'tag.gpgsign', 'false'], directoryPath});
  writeFileSync(join(directoryPath, 'release.txt'), 'release', 'utf8');
  runGitCommand({commandArguments: ['add', 'release.txt'], directoryPath});
  runGitCommand({commandArguments: ['commit', '--quiet', '-m', 'Create release commit'], directoryPath});
  const commitSha = runGitCommand({commandArguments: ['rev-parse', 'HEAD'], directoryPath}).trim();

  return {
    directoryPath,
    commitSha,
    async executeGitCommand(commandArguments) {
      return runGitCommand({commandArguments, directoryPath});
    },
  };
}

function createAnnotatedTag(options: {
  readonly directoryPath: string;
  readonly tagName: string;
  readonly annotation: string;
}): void {
  runGitCommand({
    commandArguments: ['tag', '-a', options.tagName, '-m', options.annotation],
    directoryPath: options.directoryPath,
  });
}

function createMaintenanceAnnotation(options: {
  readonly tagName: string;
  readonly applicationVersion: string;
  readonly commitSha: string;
}): string {
  const checksum = 'a'.repeat(64);
  const workflowRunId = '123456';

  return [
    `Release: ${options.tagName}`,
    'Release kind: maintenance',
    'Release track: release/1.2',
    `Application version: ${options.applicationVersion}`,
    'Maintenance line key: v1.2.1-track',
    'Source Production tag: v1.2.1',
    `Maintenance commit: ${options.commitSha}`,
    'Maintenance validation: passed',
    `Source workflow run ID: ${workflowRunId}`,
    `Distribution artifact: maintenance-distribution-${options.tagName}-1`,
    `Distribution archive SHA-256: ${checksum}`,
    `EBS artifact SHA-256: ${checksum}`,
    `Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/${workflowRunId}`,
    'Dispatch reason: AVS security update',
  ].join('\n');
}

describe('hosted Production tag Git adapter', () => {
  it('returns the peeled commit for a new explicitly classified Production release', async () => {
    const temporaryRepository = createTemporaryGitRepository();

    try {
      createAnnotatedTag({
        directoryPath: temporaryRepository.directoryPath,
        tagName: 'v1.7.0',
        annotation: 'Release: v1.7.0\nRelease kind: production',
      });

      const actualCommitResult = await readHostedProductionTagCommitFromGit({
        executeGitCommand: temporaryRepository.executeGitCommand,
        tagName: 'v1.7.0',
      }).toPromise();

      nodeAssert(actualCommitResult.isOk);
      expect(actualCommitResult.value).toBe(temporaryRepository.commitSha);
    } finally {
      rmSync(temporaryRepository.directoryPath, {force: true, recursive: true});
    }
  });

  it.each([
    ['v1.2.2', '1.2.2'],
    ['v1.2.2-rc.1', '1.2.2-rc.1'],
  ])('rejects maintenance identity %s from hosted Production', async (tagName, applicationVersion) => {
    const temporaryRepository = createTemporaryGitRepository();

    try {
      createAnnotatedTag({
        directoryPath: temporaryRepository.directoryPath,
        tagName,
        annotation: createMaintenanceAnnotation({
          tagName,
          applicationVersion,
          commitSha: temporaryRepository.commitSha,
        }),
      });

      const actualCommitResult = await readHostedProductionTagCommitFromGit({
        executeGitCommand: temporaryRepository.executeGitCommand,
        tagName,
      }).toPromise();

      nodeAssert(actualCommitResult.isErr);
      expect(actualCommitResult.error.message).toContain('not eligible for hosted Production');
    } finally {
      rmSync(temporaryRepository.directoryPath, {force: true, recursive: true});
    }
  });

  it('accepts a historical lightweight date-based Production tag', async () => {
    const temporaryRepository = createTemporaryGitRepository();
    const tagName = '2026-06-19.1-production';

    try {
      runGitCommand({commandArguments: ['tag', tagName], directoryPath: temporaryRepository.directoryPath});

      const actualCommitResult = await readHostedProductionTagCommitFromGit({
        executeGitCommand: temporaryRepository.executeGitCommand,
        tagName,
      }).toPromise();

      nodeAssert(actualCommitResult.isOk);
      expect(actualCommitResult.value).toBe(temporaryRepository.commitSha);
    } finally {
      rmSync(temporaryRepository.directoryPath, {force: true, recursive: true});
    }
  });
});
