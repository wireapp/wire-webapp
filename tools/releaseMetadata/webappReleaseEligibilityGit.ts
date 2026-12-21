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

import {isError} from '@sindresorhus/is';
import {Task, task} from 'true-myth';

import {parseMaintenanceApplicationTagName} from './releaseMetadata.ts';
import {parseWebAppProductionRelease} from './webappProductionRelease.ts';
import {classifyWebAppReleaseTag} from './webappReleaseEligibility.ts';
import type {WebAppReleaseIdentity} from './webappReleaseEligibility.ts';
import type {ExecuteWebAppReleaseGitCommand} from './webappReleaseHistoryGit.ts';

export type ReadWebAppReleaseIdentityFromGitOptions = {
  readonly executeGitCommand: ExecuteWebAppReleaseGitCommand;
  readonly tagName: string;
};

export type ReadHostedProductionTagCommitFromGitOptions = {
  readonly executeGitCommand: ExecuteWebAppReleaseGitCommand;
  readonly tagName: string;
};

type ExecuteReleaseIdentityGitCommandOptions = {
  readonly executeGitCommand: ExecuteWebAppReleaseGitCommand;
  readonly commandArguments: readonly string[];
};

const fullCommitShaPattern = /^[0-9a-f]{40}$/iu;

function executeReleaseIdentityGitCommand(options: ExecuteReleaseIdentityGitCommandOptions): Promise<string> {
  return options.executeGitCommand(options.commandArguments);
}

export function readWebAppReleaseIdentityFromGit(
  options: ReadWebAppReleaseIdentityFromGitOptions,
): Task<WebAppReleaseIdentity, Error> {
  const {executeGitCommand, tagName} = options;
  const tagReference = `refs/tags/${tagName}`;

  return task.tryOrElse(
    (error: unknown): Error => {
      const errorMessage = isError(error) ? error.message : String(error);
      return new Error(`Unable to verify WebApp release tag ${tagName}: ${errorMessage}`, {cause: error});
    },
    async (): Promise<WebAppReleaseIdentity> => {
      const tagObjectType = await executeReleaseIdentityGitCommand({
        executeGitCommand,
        commandArguments: ['cat-file', '-t', tagReference],
      });
      if (tagObjectType.trim() !== 'tag') {
        throw new Error(`WebApp release tag must be annotated: ${tagName}`);
      }

      const tagObjectSha = (
        await executeReleaseIdentityGitCommand({
          executeGitCommand,
          commandArguments: ['rev-parse', '--verify', '--end-of-options', tagReference],
        })
      ).trim();
      if (!fullCommitShaPattern.test(tagObjectSha)) {
        throw new Error(`WebApp release tag did not resolve to a tag object SHA: ${tagName}`);
      }

      const commitSha = (
        await executeReleaseIdentityGitCommand({
          executeGitCommand,
          commandArguments: ['rev-parse', '--verify', '--end-of-options', `${tagReference}^{commit}`],
        })
      ).trim();
      if (!fullCommitShaPattern.test(commitSha)) {
        throw new Error(`WebApp release tag did not resolve to a commit SHA: ${tagName}`);
      }

      const annotation = await executeReleaseIdentityGitCommand({
        executeGitCommand,
        commandArguments: ['for-each-ref', '--format=%(contents)', tagReference],
      });
      const releaseIdentityResult = classifyWebAppReleaseTag({tagName, tagObjectSha, commitSha, annotation});
      if (releaseIdentityResult.isErr) {
        throw releaseIdentityResult.error;
      }

      return releaseIdentityResult.value;
    },
  );
}

export function readHostedProductionTagCommitFromGit(
  options: ReadHostedProductionTagCommitFromGitOptions,
): Task<string, Error> {
  const {executeGitCommand, tagName} = options;
  const productionReleaseResult = parseWebAppProductionRelease(tagName);

  if (productionReleaseResult.isErr) {
    const maintenanceApplicationTagResult = parseMaintenanceApplicationTagName(tagName);
    if (maintenanceApplicationTagResult.isOk) {
      return readWebAppReleaseIdentityFromGit({executeGitCommand, tagName}).andThen(releaseIdentity => {
        if (releaseIdentity.kind === 'maintenance') {
          return Task.reject(new Error(`Maintenance release ${tagName} is not eligible for hosted Production`));
        }

        return Task.resolve(releaseIdentity.commitSha);
      });
    }

    return Task.reject(productionReleaseResult.error);
  }

  if (productionReleaseResult.value.kind === 'semver') {
    return readWebAppReleaseIdentityFromGit({executeGitCommand, tagName}).andThen(releaseIdentity => {
      if (releaseIdentity.kind !== 'production') {
        return Task.reject(new Error(`Maintenance release ${tagName} is not eligible for hosted Production`));
      }

      return Task.resolve(releaseIdentity.commitSha);
    });
  }

  return task.tryOrElse(
    (error: unknown): Error => {
      const errorMessage = isError(error) ? error.message : String(error);
      return new Error(`Unable to verify historical Production tag ${tagName}: ${errorMessage}`, {cause: error});
    },
    async (): Promise<string> => {
      const tagReference = `refs/tags/${tagName}`;
      const commitSha = (
        await executeGitCommand(['rev-parse', '--verify', '--end-of-options', `${tagReference}^{commit}`])
      ).trim();
      if (!fullCommitShaPattern.test(commitSha)) {
        throw new Error(`Historical Production tag did not resolve to a commit SHA: ${tagName}`);
      }

      return commitSha.toLowerCase();
    },
  );
}
