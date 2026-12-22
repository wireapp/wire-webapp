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
import {Maybe, Result, Task, task} from 'true-myth';

import {parseMaintenanceApplicationTagName, validateMaintenanceTagName} from './releaseMetadata.ts';
import {isStableProductionReleaseIdentity} from './webappReleaseEligibility.ts';
import type {WebAppReleaseIdentity} from './webappReleaseEligibility.ts';
import {readWebAppReleaseIdentityFromGit} from './webappReleaseEligibilityGit.ts';
import type {ExecuteWebAppReleaseGitCommand} from './webappReleaseHistoryGit.ts';
import {isPreOneWebAppVersion, parseBetaWebAppTagName, parseStableWebAppTagName} from './webappReleaseIdentity.ts';
import type {WebAppVersion} from './webappVersion.ts';
import {compareWebAppVersions} from './webappVersion.ts';

export type StableWebAppRelease = {
  readonly version: WebAppVersion;
  readonly tagName: string;
  readonly commitSha: string;
};

export type DiscoverStableWebAppReleasesOptions = {
  readonly executeGitCommand: ExecuteWebAppReleaseGitCommand;
};

export type SelectLatestStableWebAppReleaseOptions = {
  readonly stableReleases: readonly StableWebAppRelease[];
};

const intendedWebAppTagPrefixPattern = /^v\d/;

type WebAppTagNameClassification = 'inspect-release-identity' | 'ignore';

function classifyWebAppTagName(tagName: string): Result<WebAppTagNameClassification, Error> {
  const stableVersionResult = parseStableWebAppTagName(tagName);
  if (stableVersionResult.isOk) {
    if (isPreOneWebAppVersion(stableVersionResult.value)) {
      return Result.ok('ignore');
    }

    return Result.ok('inspect-release-identity');
  }

  const betaTagResult = parseBetaWebAppTagName(tagName);
  if (betaTagResult.isOk) {
    return Result.ok('ignore');
  }

  const maintenanceTagResult = validateMaintenanceTagName(tagName);
  if (maintenanceTagResult.isOk) {
    return Result.ok('ignore');
  }

  const maintenanceApplicationTagResult = parseMaintenanceApplicationTagName(tagName);
  if (maintenanceApplicationTagResult.isOk) {
    return Result.ok('inspect-release-identity');
  }

  if (intendedWebAppTagPrefixPattern.test(tagName)) {
    return Result.err(new Error(`Malformed WebApp SemVer tag found in Git history: ${tagName}`));
  }

  return Result.ok('ignore');
}

export function discoverWebAppReleaseIdentities(
  options: DiscoverStableWebAppReleasesOptions,
): Task<readonly WebAppReleaseIdentity[], Error> {
  const {executeGitCommand} = options;

  return task.tryOrElse(
    (error: unknown) => {
      return isError(error) ? error : new Error(String(error));
    },
    async (): Promise<readonly WebAppReleaseIdentity[]> => {
      const tagList = await executeGitCommand(['tag', '--list']);
      const releases: WebAppReleaseIdentity[] = [];

      for (const tagName of tagList.split(/\r?\n/u)) {
        const classification = classifyWebAppTagName(tagName);
        if (classification.isErr) {
          throw classification.error;
        }

        if (classification.value === 'ignore') {
          continue;
        }

        const identity = await readWebAppReleaseIdentityFromGit({executeGitCommand, tagName}).toPromise();
        if (identity.isErr) {
          throw identity.error;
        }

        releases.push(identity.value);
      }

      return releases;
    },
  );
}

export function discoverStableWebAppReleases(
  options: DiscoverStableWebAppReleasesOptions,
): Task<readonly StableWebAppRelease[], Error> {
  return discoverWebAppReleaseIdentities(options).map(releases => {
    return releases.filter(isStableProductionReleaseIdentity).map(release => {
      return {version: release.version, tagName: release.tagName, commitSha: release.commitSha};
    });
  });
}

export function selectLatestStableWebAppRelease(
  options: SelectLatestStableWebAppReleaseOptions,
): Result<StableWebAppRelease, Error> {
  const {stableReleases} = options;
  const firstStableReleaseMaybe = Maybe.of(stableReleases.at(0));
  if (firstStableReleaseMaybe.isNothing) {
    return Result.err(new Error('No stable WebApp SemVer tag exists; expected an annotated vMAJOR.MINOR.PATCH tag'));
  }

  let latestStableRelease = firstStableReleaseMaybe.value;
  for (const stableRelease of stableReleases.slice(1)) {
    const versionComparisonResult = compareWebAppVersions(stableRelease.version, latestStableRelease.version);
    if (versionComparisonResult.isErr) {
      return Result.err(versionComparisonResult.error);
    }

    if (versionComparisonResult.value > 0) {
      latestStableRelease = stableRelease;
    }
  }

  return Result.ok(latestStableRelease);
}
