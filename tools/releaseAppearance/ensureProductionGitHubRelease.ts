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

import {Result, Task} from 'true-myth';

import type {GitHubReleaseClient, GitHubReleaseRecord} from './githubReleaseClient.ts';
import {precedingProductionRelease} from './releaseHistory.ts';

import {parseStableWebAppTagName} from '../releaseMetadata/webappReleaseIdentity.ts';
import type {StableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';

export type ProductionGitHubReleaseAction = 'created' | 'already_draft' | 'already_published';
export type ProductionGitHubReleaseState = 'draft' | 'published';

export type ProductionGitHubReleaseHandoff = {
  readonly action: ProductionGitHubReleaseAction;
  readonly state: ProductionGitHubReleaseState;
  readonly tagName: string;
  readonly url: string;
};

export type EnsureProductionGitHubReleaseOptions = {
  readonly productionTagName: string;
};

export type EnsureProductionGitHubReleaseDependencies = {
  readonly githubReleaseClient: GitHubReleaseClient;
  readonly productionReleases: readonly StableWebAppRelease[];
};

const noPrecedingProductionReleaseNotes =
  'No preceding stable WebApp Production release was found. Add the customer-facing changelog manually before publication.';

function createExistingReleaseHandoff(
  productionTagName: string,
  existingRelease: GitHubReleaseRecord,
): Result<ProductionGitHubReleaseHandoff, Error> {
  if (existingRelease.tagName !== productionTagName) {
    return Result.err(
      new Error(`The GitHub Release lookup returned tag ${existingRelease.tagName} instead of ${productionTagName}.`),
    );
  }

  if (existingRelease.isDraft) {
    return Result.ok({
      action: 'already_draft',
      state: 'draft',
      tagName: existingRelease.tagName,
      url: existingRelease.htmlUrl,
    });
  }

  return Result.ok({
    action: 'already_published',
    state: 'published',
    tagName: existingRelease.tagName,
    url: existingRelease.htmlUrl,
  });
}

function createNewReleaseHandoff(
  productionTagName: string,
  createdRelease: GitHubReleaseRecord,
): Result<ProductionGitHubReleaseHandoff, Error> {
  if (createdRelease.tagName !== productionTagName) {
    return Result.err(
      new Error(`The GitHub Release creation returned tag ${createdRelease.tagName} instead of ${productionTagName}.`),
    );
  }

  if (!createdRelease.isDraft) {
    return Result.err(new Error(`The GitHub Release for ${productionTagName} was not created as a draft.`));
  }

  return Result.ok({action: 'created', state: 'draft', tagName: createdRelease.tagName, url: createdRelease.htmlUrl});
}

export function ensureProductionGitHubRelease(
  options: EnsureProductionGitHubReleaseOptions,
  dependencies: EnsureProductionGitHubReleaseDependencies,
): Task<ProductionGitHubReleaseHandoff, Error> {
  const {productionTagName} = options;
  const version = parseStableWebAppTagName(productionTagName);
  if (version.isErr) {
    return Task.reject(new Error(`Invalid stable WebApp Production tag: ${productionTagName}`));
  }

  const isHostedRelease = dependencies.productionReleases.some(release => {
    return release.tagName === productionTagName;
  });
  if (!isHostedRelease) {
    return Task.reject(new Error(`Not a hosted Production release: ${productionTagName}`));
  }

  return dependencies.githubReleaseClient.findReleaseByTag({tagName: productionTagName}).andThen(existingRelease => {
    if (existingRelease.isJust) {
      return createExistingReleaseHandoff(productionTagName, existingRelease.value);
    }

    const precedingProductionTag = precedingProductionRelease(dependencies.productionReleases, {
      version: version.value,
    });
    if (precedingProductionTag.isNothing) {
      return dependencies.githubReleaseClient
        .createDraftRelease({productionTagName, body: noPrecedingProductionReleaseNotes})
        .andThen(createdRelease => {
          return createNewReleaseHandoff(productionTagName, createdRelease);
        });
    }

    return dependencies.githubReleaseClient
      .generateReleaseNotes({
        productionTagName,
        precedingProductionTagName: precedingProductionTag.value.tagName,
      })
      .andThen(generatedReleaseNotes => {
        return dependencies.githubReleaseClient.createDraftRelease({
          productionTagName,
          body: generatedReleaseNotes.body,
        });
      })
      .andThen(createdRelease => {
        return createNewReleaseHandoff(productionTagName, createdRelease);
      });
  });
}
