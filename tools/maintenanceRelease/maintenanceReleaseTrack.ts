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

import {Result} from 'true-myth';
import {isDefined} from 'ts-extras';

import {parseMaintenanceApplicationTagName} from '../releaseMetadata/releaseMetadata.ts';
import {selectLatestStableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';
import type {StableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';
import {compareWebAppVersions} from '../releaseMetadata/webappVersion.ts';
import type {WebAppVersion} from '../releaseMetadata/webappVersion.ts';

export type MaintenanceTrackRelease = {
  readonly tagName: string;
  readonly applicationVersion: string;
  readonly releaseTrack: string;
  readonly maintenanceLineKey: string;
  readonly sourceProductionTag: string;
  readonly commitSha: string;
};

export type ValidateMaintenanceTrackReleaseOptions = {
  readonly releaseTrack: string;
  readonly sourceProductionTag: string;
  readonly sourceCommitSha: string;
  readonly applicationVersion: string;
  readonly releaseKind: 'ga' | 'prerelease';
  readonly releaseCommitSha: string;
  readonly regularProductionReleases: readonly StableWebAppRelease[];
  readonly regularReleaseReservations: readonly string[];
  readonly maintenanceTrackReleases: readonly MaintenanceTrackRelease[];
  readonly cumulativeCommitShas: readonly string[];
};

export type MaintenanceReleaseSeries = {
  readonly major: number;
  readonly minor: number;
};

const releaseTrackPattern = /^release\/([1-9]\d*)\.(0|[1-9]\d*)$/u;
const fullCommitShaPattern = /^[0-9a-f]{40}$/iu;
const minorVersionCaptureGroupIndex = 2;

export function parseMaintenanceReleaseTrack(releaseTrack: string): Result<MaintenanceReleaseSeries, Error> {
  const releaseTrackMatch = releaseTrackPattern.exec(releaseTrack);
  const majorVersionText = releaseTrackMatch?.at(1);
  const minorVersionText = releaseTrackMatch?.at(minorVersionCaptureGroupIndex);

  if (!isDefined(majorVersionText) || !isDefined(minorVersionText)) {
    return Result.err(new Error(`Invalid WebApp release track: ${releaseTrack}`));
  }

  return Result.ok({major: Number(majorVersionText), minor: Number(minorVersionText)});
}

function releaseSeriesForVersion(version: string): MaintenanceReleaseSeries {
  const versionParts = version.split('.');
  const majorVersionText = versionParts.at(0);
  const minorVersionText = versionParts.at(1);

  return {major: Number(majorVersionText), minor: Number(minorVersionText)};
}

function releaseSeriesEquals(leftSeries: MaintenanceReleaseSeries, rightSeries: MaintenanceReleaseSeries): boolean {
  return leftSeries.major === rightSeries.major && leftSeries.minor === rightSeries.minor;
}

function compareReleaseSeries(leftSeries: MaintenanceReleaseSeries, rightSeries: MaintenanceReleaseSeries): -1 | 0 | 1 {
  if (leftSeries.major !== rightSeries.major) {
    return leftSeries.major < rightSeries.major ? -1 : 1;
  }

  if (leftSeries.minor === rightSeries.minor) {
    return 0;
  }

  return leftSeries.minor < rightSeries.minor ? -1 : 1;
}

function isValidFullCommitSha(commitSha: string): boolean {
  return fullCommitShaPattern.test(commitSha);
}

function isCandidateVersionForReleaseKind(options: {
  readonly applicationVersion: string;
  readonly releaseKind: 'ga' | 'prerelease';
}): boolean {
  const maintenanceTagResult = parseMaintenanceApplicationTagName(`v${options.applicationVersion}`);
  if (maintenanceTagResult.isErr) {
    return false;
  }

  return (
    (options.releaseKind === 'ga' && maintenanceTagResult.value.kind === 'stable') ||
    (options.releaseKind === 'prerelease' && maintenanceTagResult.value.kind === 'prerelease')
  );
}

function hasCumulativeHistory(options: {
  readonly sourceCommitSha: string;
  readonly releaseCommitSha: string;
  readonly maintenanceTrackReleases: readonly MaintenanceTrackRelease[];
  readonly cumulativeCommitShas: readonly string[];
}): boolean {
  const cumulativeCommits = new Set(
    options.cumulativeCommitShas.map(commitSha => {
      return commitSha.toLowerCase();
    }),
  );
  const requiredCommitShas = [
    options.sourceCommitSha,
    options.releaseCommitSha,
    ...options.maintenanceTrackReleases.map(release => {
      return release.commitSha;
    }),
  ];

  return requiredCommitShas.every(commitSha => {
    return cumulativeCommits.has(commitSha.toLowerCase());
  });
}

function hasMatchingLatestPrerelease(options: {
  readonly maintenanceTrackReleases: readonly MaintenanceTrackRelease[];
  readonly stableVersion: WebAppVersion;
  readonly releaseCommitSha: string;
}): boolean {
  const matchingPrereleases = options.maintenanceTrackReleases.flatMap(release => {
    const tagResult = parseMaintenanceApplicationTagName(release.tagName);
    if (
      tagResult.isErr ||
      tagResult.value.kind !== 'prerelease' ||
      tagResult.value.stableVersion !== options.stableVersion
    ) {
      return [];
    }

    return [
      {
        prereleaseNumber: tagResult.value.prereleaseNumber,
        commitSha: release.commitSha,
      },
    ];
  });
  const highestPrereleaseNumber = Math.max(
    0,
    ...matchingPrereleases.map(release => {
      return release.prereleaseNumber;
    }),
  );
  const latestPrerelease = matchingPrereleases.find(release => {
    return release.prereleaseNumber === highestPrereleaseNumber;
  });

  return (
    isDefined(latestPrerelease) && latestPrerelease.commitSha.toLowerCase() === options.releaseCommitSha.toLowerCase()
  );
}

function hasAlreadyPublishedCommit(options: {
  readonly applicationVersion: string;
  readonly releaseKind: 'ga' | 'prerelease';
  readonly releaseCommitSha: string;
  readonly maintenanceTrackReleases: readonly MaintenanceTrackRelease[];
}): boolean {
  const candidateTagName = `v${options.applicationVersion}`;
  const duplicateVersionExists = options.maintenanceTrackReleases.some(release => {
    return release.tagName === candidateTagName;
  });
  if (duplicateVersionExists) {
    return true;
  }

  const sameCommitWasReleased = options.maintenanceTrackReleases.some(release => {
    return release.commitSha.toLowerCase() === options.releaseCommitSha.toLowerCase();
  });
  if (!sameCommitWasReleased) {
    return false;
  }

  const candidateTagResult = parseMaintenanceApplicationTagName(candidateTagName);
  if (candidateTagResult.isErr || candidateTagResult.value.kind !== 'stable' || options.releaseKind !== 'ga') {
    return true;
  }

  return !hasMatchingLatestPrerelease({
    maintenanceTrackReleases: options.maintenanceTrackReleases,
    stableVersion: candidateTagResult.value.stableVersion,
    releaseCommitSha: options.releaseCommitSha,
  });
}

function validateSourceProductionRelease(options: {
  readonly sourceProductionTag: string;
  readonly sourceCommitSha: string;
  readonly releaseSeries: MaintenanceReleaseSeries;
  readonly regularProductionReleases: readonly StableWebAppRelease[];
}): Result<StableWebAppRelease, Error> {
  const sourceRelease = options.regularProductionReleases.find(release => {
    return release.tagName === options.sourceProductionTag;
  });
  if (!isDefined(sourceRelease) || sourceRelease.commitSha.toLowerCase() !== options.sourceCommitSha.toLowerCase()) {
    return Result.err(
      new Error(`Source Production release ${options.sourceProductionTag} is not in regular release history`),
    );
  }

  const productionReleasesInSeries = options.regularProductionReleases.filter(release => {
    return releaseSeriesEquals(releaseSeriesForVersion(release.version), options.releaseSeries);
  });
  const latestProductionReleaseInSeriesResult = selectLatestStableWebAppRelease({
    stableReleases: productionReleasesInSeries,
  });
  if (latestProductionReleaseInSeriesResult.isErr) {
    return Result.err(
      new Error(
        `No regular Production release exists in ${options.releaseSeries.major}.${options.releaseSeries.minor}`,
      ),
    );
  }

  if (latestProductionReleaseInSeriesResult.value.tagName !== options.sourceProductionTag) {
    return Result.err(
      new Error(
        `Source Production tag ${options.sourceProductionTag} is not the latest release in its major/minor series`,
      ),
    );
  }

  return Result.ok(sourceRelease);
}

export function validateMaintenanceTrackRelease(options: ValidateMaintenanceTrackReleaseOptions): Result<void, Error> {
  const releaseSeriesResult = parseMaintenanceReleaseTrack(options.releaseTrack);
  if (releaseSeriesResult.isErr) {
    return Result.err(releaseSeriesResult.error);
  }

  if (!isValidFullCommitSha(options.sourceCommitSha) || !isValidFullCommitSha(options.releaseCommitSha)) {
    return Result.err(new Error('Release track source and release commits must be full hexadecimal SHAs'));
  }

  if (
    !isCandidateVersionForReleaseKind({
      applicationVersion: options.applicationVersion,
      releaseKind: options.releaseKind,
    })
  ) {
    return Result.err(
      new Error(`Application version ${options.applicationVersion} does not match release type ${options.releaseKind}`),
    );
  }

  const candidateTagResult = parseMaintenanceApplicationTagName(`v${options.applicationVersion}`);
  if (candidateTagResult.isErr) {
    return Result.err(candidateTagResult.error);
  }

  const candidateSeries = releaseSeriesForVersion(candidateTagResult.value.stableVersion);
  if (!releaseSeriesEquals(candidateSeries, releaseSeriesResult.value)) {
    return Result.err(
      new Error(`Application version ${options.applicationVersion} does not belong to ${options.releaseTrack}`),
    );
  }

  const sourceReleaseResult = validateSourceProductionRelease({
    sourceProductionTag: options.sourceProductionTag,
    sourceCommitSha: options.sourceCommitSha,
    releaseSeries: releaseSeriesResult.value,
    regularProductionReleases: options.regularProductionReleases,
  });
  if (sourceReleaseResult.isErr) {
    return Result.err(sourceReleaseResult.error);
  }

  const candidateVersionAfterSourceResult = compareWebAppVersions(
    candidateTagResult.value.stableVersion,
    sourceReleaseResult.value.version,
  );
  if (candidateVersionAfterSourceResult.isErr) {
    return Result.err(candidateVersionAfterSourceResult.error);
  }

  if (candidateVersionAfterSourceResult.value <= 0) {
    return Result.err(
      new Error(
        `Maintenance application version ${options.applicationVersion} must follow ${sourceReleaseResult.value.version}`,
      ),
    );
  }

  const latestProductionReleaseResult = selectLatestStableWebAppRelease({
    stableReleases: options.regularProductionReleases,
  });
  if (latestProductionReleaseResult.isErr) {
    return Result.err(latestProductionReleaseResult.error);
  }

  const latestProductionSeries = releaseSeriesForVersion(latestProductionReleaseResult.value.version);
  if (compareReleaseSeries(releaseSeriesResult.value, latestProductionSeries) >= 0) {
    return Result.err(new Error(`Maintenance track ${options.releaseTrack} is not a historical major/minor series`));
  }

  for (const existingRelease of options.maintenanceTrackReleases) {
    const existingTagResult = parseMaintenanceApplicationTagName(existingRelease.tagName);
    if (existingTagResult.isErr) {
      return Result.err(existingTagResult.error);
    }

    const existingReleaseSeries = releaseSeriesForVersion(existingTagResult.value.stableVersion);
    if (!releaseSeriesEquals(existingReleaseSeries, releaseSeriesResult.value)) {
      continue;
    }

    if (existingRelease.releaseTrack !== options.releaseTrack) {
      return Result.err(new Error(`A divergent maintenance release track already exists in ${options.releaseTrack}`));
    }

    if (
      existingRelease.sourceProductionTag !== options.sourceProductionTag ||
      existingRelease.maintenanceLineKey !== `${options.sourceProductionTag}-track`
    ) {
      return Result.err(new Error(`Maintenance release ${existingRelease.tagName} has inconsistent track identity`));
    }
  }

  const conflictingRegularReleaseExists = options.regularProductionReleases.some(release => {
    return release.version === candidateTagResult.value.stableVersion;
  });
  if (conflictingRegularReleaseExists) {
    return Result.err(
      new Error(`Regular Production release v${candidateTagResult.value.stableVersion} already exists`),
    );
  }

  if (options.regularReleaseReservations.includes(candidateTagResult.value.stableVersion)) {
    return Result.err(
      new Error(`Regular release ${candidateTagResult.value.stableVersion} is reserved by an active release branch`),
    );
  }

  if (!hasCumulativeHistory(options)) {
    return Result.err(
      new Error('Release track does not contain its Production base and every previous maintenance release'),
    );
  }

  if (options.sourceCommitSha.toLowerCase() === options.releaseCommitSha.toLowerCase()) {
    return Result.err(new Error('Release track has no changes after its Production base'));
  }

  if (hasAlreadyPublishedCommit(options)) {
    return Result.err(new Error(`Release track commit ${options.releaseCommitSha} has already been published`));
  }

  return Result.ok(undefined);
}
