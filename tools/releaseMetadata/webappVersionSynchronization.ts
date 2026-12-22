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

import {isNull, isString, isUndefined} from '@sindresorhus/is';
import {Maybe, Result} from 'true-myth';

import {createStableWebAppTagName, parseStableWebAppTagName} from './webappReleaseIdentity.ts';
import type {StableWebAppTagName} from './webappReleaseIdentity.ts';
import {validateWebAppVersion} from './webappVersion.ts';
import type {WebAppVersion} from './webappVersion.ts';

declare const webAppVersionSynchronizationBranchNameBrand: unique symbol;

export type WebAppVersionSynchronizationBranchName = string & {
  readonly [webAppVersionSynchronizationBranchNameBrand]: 'WebAppVersionSynchronizationBranchName';
};

export type WebAppVersionSynchronizationPullRequest = {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  readonly state: 'open' | 'closed';
  readonly mergedAt: string | null;
  readonly baseBranch: string;
  readonly headBranch: string;
};

export type WebAppVersionSynchronizationMarker = {
  readonly productionTagName: StableWebAppTagName;
  readonly webAppVersion: WebAppVersion;
};

export type WebAppVersionSynchronizationRecord = {
  readonly pullRequest: WebAppVersionSynchronizationPullRequest;
  readonly marker: WebAppVersionSynchronizationMarker;
};

export type WebAppVersionSynchronizationRequest = WebAppVersionSynchronizationMarker;

export type WebAppVersionSynchronizationUnresolvedState = 'open' | 'closed-without-merge';

type WebAppVersionSynchronizationInspectionDetails = {
  readonly productionTagName: StableWebAppTagName;
  readonly webAppVersion: WebAppVersion;
  readonly pullRequestNumber: number;
  readonly pullRequestUrl: string;
  readonly branchName: WebAppVersionSynchronizationBranchName;
};

export type WebAppVersionSynchronizationInspection =
  | {
      readonly kind: 'available';
      readonly productionTagName: StableWebAppTagName;
      readonly webAppVersion: WebAppVersion;
    }
  | ({readonly kind: 'matching-open'} & WebAppVersionSynchronizationInspectionDetails)
  | ({readonly kind: 'matching-merged'} & WebAppVersionSynchronizationInspectionDetails)
  | ({readonly kind: 'closed-without-merge'} & WebAppVersionSynchronizationInspectionDetails)
  | ({readonly kind: 'blocked-by-previous-unresolved'} & WebAppVersionSynchronizationInspectionDetails & {
        readonly blockingProductionTagName: StableWebAppTagName;
        readonly blockingWebAppVersion: WebAppVersion;
        readonly blockingSynchronizationState: WebAppVersionSynchronizationUnresolvedState;
      })
  | {
      readonly kind: 'conflict';
      readonly productionTagName: StableWebAppTagName;
      readonly webAppVersion: WebAppVersion;
      readonly reason: string;
    };

export type WebAppVersionSynchronizationBranch = {
  readonly branchName: WebAppVersionSynchronizationBranchName;
  readonly productionTagName: StableWebAppTagName;
  readonly webAppVersion: WebAppVersion;
};

export type ResolveWebAppVersionSynchronizationStateOptions = {
  readonly request: WebAppVersionSynchronizationRequest;
  readonly pullRequests: readonly WebAppVersionSynchronizationPullRequest[];
};

type CreateWebAppVersionSynchronizationInspectionOptions = {
  readonly kind: 'matching-open' | 'matching-merged' | 'closed-without-merge';
  readonly record: WebAppVersionSynchronizationRecord;
};

const synchronizationBranchPrefix = 'webapp-version-';
const synchronizationMarkerPrefix = '<!-- wire-webapp-version-sync:semver';
const synchronizationMarkerPattern =
  /<!-- wire-webapp-version-sync:semver production-tag=(?<productionTag>\S+) version=(?<version>\S+) -->/;
const synchronizationBranchPattern = /^webapp-version-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;

export function createWebAppVersionSynchronizationRequest(
  productionTagName: string,
): Result<WebAppVersionSynchronizationRequest, Error> {
  const webAppVersionResult = parseStableWebAppTagName(productionTagName);
  if (webAppVersionResult.isErr) {
    return Result.err(webAppVersionResult.error);
  }

  const stableTagNameResult = createStableWebAppTagName(webAppVersionResult.value);
  if (stableTagNameResult.isErr) {
    return Result.err(stableTagNameResult.error);
  }

  return Result.ok({
    productionTagName: stableTagNameResult.value,
    webAppVersion: webAppVersionResult.value,
  });
}

export function createWebAppVersionSynchronizationBranchName(
  webAppVersion: string,
): Result<WebAppVersionSynchronizationBranchName, Error> {
  const versionResult = validateWebAppVersion(webAppVersion);
  if (versionResult.isErr) {
    return Result.err(versionResult.error);
  }

  return Result.ok(`${synchronizationBranchPrefix}${versionResult.value}` as WebAppVersionSynchronizationBranchName);
}

export function validateWebAppVersionSynchronizationBranchName(
  branchName: string,
): Result<WebAppVersionSynchronizationBranch, Error> {
  const version = synchronizationBranchPattern.exec(branchName)?.at(1);
  if (isUndefined(version)) {
    return Result.err(new Error(`Invalid WebApp version synchronization branch name: ${branchName}`));
  }

  return createWebAppVersionSynchronizationRequest(`v${version}`).map(request => {
    return {...request, branchName: branchName as WebAppVersionSynchronizationBranchName};
  });
}

export function createWebAppVersionSynchronizationMarker(productionTagName: string): Result<string, Error> {
  const requestResult = createWebAppVersionSynchronizationRequest(productionTagName);
  if (requestResult.isErr) {
    return Result.err(requestResult.error);
  }

  const {productionTagName: stableTagName, webAppVersion} = requestResult.value;

  return Result.ok(`<!-- wire-webapp-version-sync:semver production-tag=${stableTagName} version=${webAppVersion} -->`);
}

export function parseWebAppVersionSynchronizationMarker(
  value: unknown,
): Result<WebAppVersionSynchronizationMarker, Error> {
  if (!isString(value)) {
    return Result.err(new Error('WebApp version synchronization marker must be a string'));
  }

  if (value.match(/<!-- wire-webapp-version-sync:semver/g)?.length !== 1) {
    return Result.err(new Error('WebApp version synchronization marker must occur exactly once'));
  }

  const marker = synchronizationMarkerPattern.exec(value)?.groups;
  const productionTagName = marker?.productionTag;
  if (isUndefined(productionTagName)) {
    return Result.err(new Error('Malformed WebApp version synchronization marker'));
  }

  return createWebAppVersionSynchronizationRequest(productionTagName).andThen(request => {
    if (request.webAppVersion !== marker?.version) {
      return Result.err(new Error(`Synchronization version does not match Production tag ${productionTagName}`));
    }

    return Result.ok(request);
  });
}

function isWebAppVersionSynchronizationPullRequest(pullRequest: WebAppVersionSynchronizationPullRequest): boolean {
  return (
    pullRequest.body.includes(synchronizationMarkerPrefix) || synchronizationBranchPattern.test(pullRequest.headBranch)
  );
}

export function parseWebAppVersionSynchronizationRecord(
  pullRequest: WebAppVersionSynchronizationPullRequest,
): Result<Maybe<WebAppVersionSynchronizationRecord>, Error> {
  if (!isWebAppVersionSynchronizationPullRequest(pullRequest)) {
    return Result.ok(Maybe.nothing<WebAppVersionSynchronizationRecord>());
  }

  const markerResult = parseWebAppVersionSynchronizationMarker(pullRequest.body);
  if (markerResult.isErr) {
    return Result.err(
      new Error(
        `Pull request #${pullRequest.number} claims to synchronize the WebApp version but has an invalid marker: ${markerResult.error.message}`,
      ),
    );
  }

  const branchResult = validateWebAppVersionSynchronizationBranchName(pullRequest.headBranch);
  if (branchResult.isErr || branchResult.value.webAppVersion !== markerResult.value.webAppVersion) {
    return Result.err(
      new Error(
        `WebApp version synchronization pull request #${pullRequest.number} has unexpected branch ${pullRequest.headBranch}`,
      ),
    );
  }

  if (pullRequest.baseBranch !== 'main') {
    return Result.err(
      new Error(`WebApp version synchronization pull request #${pullRequest.number} does not target main`),
    );
  }

  if (pullRequest.state === 'open' && !isNull(pullRequest.mergedAt)) {
    return Result.err(new Error(`Open WebApp version synchronization pull request #${pullRequest.number} is merged`));
  }

  return Result.ok(Maybe.just({pullRequest, marker: markerResult.value}));
}

function createSynchronizationInspection(
  options: CreateWebAppVersionSynchronizationInspectionOptions,
): WebAppVersionSynchronizationInspection {
  const {kind, record} = options;

  return {
    kind,
    productionTagName: record.marker.productionTagName,
    webAppVersion: record.marker.webAppVersion,
    pullRequestNumber: record.pullRequest.number,
    pullRequestUrl: record.pullRequest.url,
    branchName: record.pullRequest.headBranch as WebAppVersionSynchronizationBranchName,
  };
}

export function resolveWebAppVersionSynchronizationState(
  options: ResolveWebAppVersionSynchronizationStateOptions,
): Result<WebAppVersionSynchronizationInspection, Error> {
  const {request, pullRequests} = options;
  const records: WebAppVersionSynchronizationRecord[] = [];

  for (const pullRequest of pullRequests) {
    const recordResult = parseWebAppVersionSynchronizationRecord(pullRequest);
    if (recordResult.isErr) {
      return Result.err(recordResult.error);
    }

    if (recordResult.value.isJust) {
      records.push(recordResult.value.value);
    }
  }

  const matchingOrUnresolved = records.filter(record => {
    return record.marker.productionTagName === request.productionTagName || isNull(record.pullRequest.mergedAt);
  });
  if (matchingOrUnresolved.length > 1) {
    return Result.ok({
      ...request,
      kind: 'conflict',
      reason: 'Multiple matching or unresolved synchronization records exist',
    });
  }

  const record = matchingOrUnresolved.at(0);
  if (record === undefined) {
    return Result.ok({...request, kind: 'available'});
  }

  const {marker, pullRequest} = record;
  if (marker.productionTagName === request.productionTagName) {
    const closedState = isNull(pullRequest.mergedAt) ? 'closed-without-merge' : 'matching-merged';

    return Result.ok(
      createSynchronizationInspection({
        kind: pullRequest.state === 'open' ? 'matching-open' : closedState,
        record,
      }),
    );
  }

  return Result.ok({
    ...request,
    kind: 'blocked-by-previous-unresolved',
    blockingProductionTagName: marker.productionTagName,
    blockingWebAppVersion: marker.webAppVersion,
    blockingSynchronizationState: pullRequest.state === 'open' ? 'open' : 'closed-without-merge',
    pullRequestNumber: pullRequest.number,
    pullRequestUrl: pullRequest.url,
    branchName: pullRequest.headBranch as WebAppVersionSynchronizationBranchName,
  });
}

export function createWebAppVersionSynchronizationPullRequestTitle(webAppVersion: string): Result<string, Error> {
  const versionResult = validateWebAppVersion(webAppVersion);
  if (versionResult.isErr) {
    return Result.err(versionResult.error);
  }

  return Result.ok(`Update WebApp version to ${versionResult.value}`);
}

export function createWebAppVersionSynchronizationPullRequestBody(productionTagName: string): Result<string, Error> {
  const requestResult = createWebAppVersionSynchronizationRequest(productionTagName);
  if (requestResult.isErr) {
    return Result.err(requestResult.error);
  }

  const markerResult = createWebAppVersionSynchronizationMarker(requestResult.value.productionTagName);
  if (markerResult.isErr) {
    return Result.err(markerResult.error);
  }

  const {productionTagName: stableTagName, webAppVersion} = requestResult.value;

  return Result.ok(
    [
      'Synchronizes the WebApp package version with the successfully released Production version.',
      '',
      `Production tag: ${stableTagName}`,
      `WebApp package version: ${webAppVersion}`,
      '',
      'Production was already verified and distributed. This pull request only reconciles repository package metadata and does not perform a release.',
      '',
      markerResult.value,
    ].join('\n'),
  );
}
