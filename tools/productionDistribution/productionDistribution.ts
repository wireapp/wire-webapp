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

import {isNonEmptyString, isPlainObject} from '@sindresorhus/is';
import semver from 'semver';
import {Result} from 'true-myth';

import {isBuildMetadata} from '../../apps/server/configuration/buildMetadata.ts';
import {parseWebAppProductionRelease} from '../releaseMetadata/webappProductionRelease.ts';

export type ProductionDistributionManifest = {
  readonly productionTag: null;
  readonly releaseVersion: string;
  readonly releaseCommitSha: string;
  readonly artifactVersion: string;
  readonly cloudArtifactChecksum: string;
  readonly sourceRunId: string;
  readonly sourceRunAttempt: string;
};

export type DistributionManifestValidationOptions = {
  readonly artifactMetadata: unknown;
  readonly manifest: unknown;
  readonly productionTag: string;
  readonly productionTagCommitSha: string;
  readonly expectedCommitSha?: string;
  readonly sourceRunId: string;
};

export type PublishedHelmChart = {
  readonly version: string;
  readonly appVersion: string;
};

export type HelmChartVersionSelection =
  | {readonly kind: 'reuse'; readonly version: string; readonly expectedArchiveSha256?: string}
  | {readonly kind: 'publish'; readonly version: string};

export type SelectHelmChartVersionOptions = {
  readonly publishedCharts: readonly PublishedHelmChart[];
  readonly applicationVersion: unknown;
  readonly immutableImageTag: unknown;
};

export type ValidateHelmReleaseImageIdentityOptions = {
  readonly applicationVersion: unknown;
  readonly immutableImageTag: unknown;
};

export type NextDevelopmentHelmChartVersionOptions = {
  readonly publishedChartVersions: readonly string[];
  readonly sourceChartVersion: unknown;
};

export type WireBuildsWebappFields = {
  readonly version: string;
  readonly repo: string;
  readonly appVersion: string;
  readonly commitUrl: string;
  readonly commit: string;
};

const historicalReleaseCharts: Readonly<
  Record<string, {readonly version: string; readonly appVersion: string; readonly sha256: string}>
> = {
  '1.0.0': {
    version: '0.8.0-pre.3789',
    appVersion: '2026-10-06.1-production-v0.34.9-0-2dc009e',
    sha256: '22137b346446b1751585d98e921c0c65d3dd6e46048891959ec104c0c94058e5',
  },
  '1.1.0': {
    version: '0.8.0-pre.3907',
    appVersion: 'v1.1.0-v0.34.9-0-695c4d9',
    sha256: '156dbd38403a426e1f85ee41669d08d21adcebc3314662e7105defca0d4831da',
  },
  '1.2.0': {
    version: '0.8.0-pre.4021',
    appVersion: 'v1.2.0-v0.34.9-0-eea2be9',
    sha256: 'c3bee4a1c211d041c61c8f195aec749cccc8cb282468cfa9d1db982971f56297',
  },
  '1.2.1': {
    version: '0.8.0-pre.4045',
    appVersion: 'v1.2.1-v0.34.9-0-b87e158',
    sha256: 'c523f70aeba1d84661d4c17f5a58fc3cf3c9808a159cdd34d988ae038169c7d5',
  },
  '1.2.2': {
    version: '0.8.0-pre.4442',
    appVersion: 'v1.2.2-v0.34.9-0-a2f5b78',
    sha256: '7718ed7e04120d2a024bdb685a910a6ea09f23c55a4956688bb0677c74d674ba',
  },
  '1.3.0': {
    version: '0.8.0-pre.4226',
    appVersion: 'v1.3.0-v0.34.9-0-46c578d',
    sha256: '6055feb6a86bb1fa92498fe5a84a3165fa6981478d44615160874872f5496e49',
  },
  '1.4.0': {
    version: '0.8.0-pre.4264',
    appVersion: 'v1.4.0-v0.34.9-0-bcd2367',
    sha256: 'b3d403d27b4925e92e1c59522e9a866500a81cd756e66d02e9156d48226bdf19',
  },
  '1.5.0': {
    version: '0.8.0-pre.4311',
    appVersion: 'v1.5.0-v0.34.9-0-95f7b52',
    sha256: 'd1b6a7f8d6384da95989e1489d25b615eea3e0d17aced31386bee2a9dba5fa2e',
  },
  '1.6.0': {
    version: '0.8.0-pre.4384',
    appVersion: 'v1.6.0-v0.34.9-0-a2fb550',
    sha256: '0150a2fa58c9726eb2630291fad7a53f788762c66fa6ac2bfe73a3601865e56b',
  },
};

const supportedReleaseVersionPattern = /^[1-9]\d*\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-rc\.[1-9]\d*)?$/u;
const legacyMaintenanceReleaseVersionPattern = /^v[1-9]\d*\.\d+\.\d+-[0-9A-Za-z-]+-maintenance\.[1-9]\d*$/u;
const legacyChartVersionPattern = /^0\.\d+\.\d+-pre\.\d+$/u;
const developmentChartVersionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-pre\.(?:0|[1-9]\d*)$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value);
}

function getNonEmptyString(value: unknown): string | undefined {
  if (!isNonEmptyString(value)) {
    return undefined;
  }

  return value;
}

export function validateProductionDistributionManifest(
  options: DistributionManifestValidationOptions,
): Result<ProductionDistributionManifest, Error> {
  const productionReleaseResult = parseWebAppProductionRelease(options.productionTag);

  if (productionReleaseResult.isErr) {
    return Result.err(productionReleaseResult.error);
  }

  if (options.productionTagCommitSha.length === 0) {
    return Result.err(new Error('Production tag commit SHA must not be empty'));
  }

  if (options.expectedCommitSha !== undefined) {
    if (options.expectedCommitSha.length === 0 || options.expectedCommitSha !== options.productionTagCommitSha) {
      return Result.err(new Error('Production tag commit does not match the expected commit SHA'));
    }
  }

  if (!isRecord(options.manifest)) {
    return Result.err(new Error('Distribution manifest must be a JSON object'));
  }

  const productionBuildVersion = productionReleaseResult.value.buildVersion;
  const manifestReleaseVersion = getNonEmptyString(options.manifest.releaseIdentifier);
  const manifestReleaseCommitSha = getNonEmptyString(options.manifest.releaseCommitSha);
  const artifactVersion = getNonEmptyString(options.manifest.artifactVersion);
  const cloudArtifactChecksum = getNonEmptyString(options.manifest.cloudArtifactChecksum);
  const sourceRunId = getNonEmptyString(options.manifest.sourceRunId);
  const sourceRunAttempt = getNonEmptyString(options.manifest.sourceRunAttempt);

  if (options.manifest.productionTag !== null) {
    return Result.err(new Error('Distribution manifest productionTag must be null before publication'));
  }

  if (manifestReleaseVersion !== productionBuildVersion) {
    return Result.err(new Error('Distribution manifest release version does not match the Production tag'));
  }

  if (manifestReleaseCommitSha !== options.productionTagCommitSha) {
    return Result.err(new Error('Distribution manifest release commit does not match the Production tag commit'));
  }

  if (artifactVersion === undefined) {
    return Result.err(new Error('Distribution manifest artifact version must not be empty'));
  }

  const {artifactMetadata} = options;
  if (!isBuildMetadata(artifactMetadata)) {
    return Result.err(new Error('Distribution artifact metadata is invalid'));
  }

  if (artifactMetadata.version !== artifactVersion) {
    return Result.err(new Error('Distribution artifact version does not match the manifest'));
  }

  if (artifactMetadata.version !== productionBuildVersion) {
    return Result.err(new Error('Distribution artifact version does not match the release version'));
  }

  if (artifactMetadata.commit !== options.productionTagCommitSha) {
    return Result.err(new Error('Distribution artifact commit does not match the Production tag commit'));
  }

  if (cloudArtifactChecksum === undefined) {
    return Result.err(new Error('Distribution manifest cloud artifact checksum must not be empty'));
  }

  if (sourceRunId !== options.sourceRunId) {
    return Result.err(new Error('Distribution manifest source run ID does not match the supplied source run ID'));
  }

  if (sourceRunAttempt === undefined) {
    return Result.err(new Error('Distribution manifest source run attempt must not be empty'));
  }

  return Result.ok({
    productionTag: null,
    releaseVersion: productionBuildVersion,
    releaseCommitSha: options.productionTagCommitSha,
    artifactVersion,
    cloudArtifactChecksum,
    sourceRunId,
    sourceRunAttempt,
  });
}

export function validateHelmReleaseImageIdentity(
  options: ValidateHelmReleaseImageIdentityOptions,
): Result<void, Error> {
  const {applicationVersion, immutableImageTag} = options;

  if (!isNonEmptyString(applicationVersion) || semver.valid(applicationVersion) === null) {
    return Result.err(new Error('Application release version must be a valid SemVer version without a leading v'));
  }

  const isSupportedReleaseVersion =
    semver.valid(applicationVersion) === applicationVersion && supportedReleaseVersionPattern.test(applicationVersion);
  const isLegacyMaintenanceReleaseVersion = legacyMaintenanceReleaseVersionPattern.test(applicationVersion);
  if (!isSupportedReleaseVersion && !isLegacyMaintenanceReleaseVersion) {
    return Result.err(
      new Error('Application release version must be a stable or rc.N SemVer version starting at 1.0.0'),
    );
  }

  if (!isNonEmptyString(immutableImageTag)) {
    return Result.err(new Error('Immutable Docker image tag must not be empty'));
  }

  const historicalReleaseChart = historicalReleaseCharts[applicationVersion];
  if (historicalReleaseChart !== undefined && historicalReleaseChart.appVersion !== immutableImageTag) {
    return Result.err(
      new Error(
        `Historical WebApp release ${applicationVersion} requires immutable image ${historicalReleaseChart.appVersion}`,
      ),
    );
  }

  return Result.ok(undefined);
}

export function selectHelmChartVersion(
  options: SelectHelmChartVersionOptions,
): Result<HelmChartVersionSelection, Error> {
  const {publishedCharts, applicationVersion, immutableImageTag} = options;
  const identityResult = validateHelmReleaseImageIdentity({applicationVersion, immutableImageTag});

  if (identityResult.isErr) {
    return Result.err(identityResult.error);
  }

  if (!isNonEmptyString(applicationVersion) || !isNonEmptyString(immutableImageTag)) {
    return Result.err(new Error('Application release version and immutable Docker image tag must not be empty'));
  }

  const historicalReleaseChart = historicalReleaseCharts[applicationVersion];
  const expectedChartVersion = historicalReleaseChart?.version ?? applicationVersion;
  const matchingExpectedVersionCharts = publishedCharts.filter(publishedChart => {
    return publishedChart.version === expectedChartVersion;
  });
  if (matchingExpectedVersionCharts.length > 1) {
    return Result.err(new Error(`More than one Helm chart has release version ${expectedChartVersion}`));
  }

  const matchingImageCharts = publishedCharts.filter(publishedChart => {
    return publishedChart.appVersion === immutableImageTag;
  });
  if (matchingImageCharts.length > 1) {
    return Result.err(new Error(`More than one Helm chart matches image tag ${immutableImageTag}`));
  }

  if (historicalReleaseChart !== undefined) {
    const matchingHistoricalChart = matchingExpectedVersionCharts.at(0);
    if (matchingHistoricalChart === undefined || matchingHistoricalChart.appVersion !== immutableImageTag) {
      return Result.err(
        new Error(`Historical WebApp release ${applicationVersion} must reuse chart ${historicalReleaseChart.version}`),
      );
    }

    return Result.ok({
      kind: 'reuse',
      version: historicalReleaseChart.version,
      expectedArchiveSha256: historicalReleaseChart.sha256,
    });
  }

  const matchingExpectedVersionChart = matchingExpectedVersionCharts.at(0);
  if (matchingExpectedVersionChart !== undefined) {
    if (matchingExpectedVersionChart.appVersion !== immutableImageTag) {
      return Result.err(
        new Error(`Helm chart ${expectedChartVersion} already exists with a different immutable image tag`),
      );
    }

    return Result.ok({kind: 'reuse', version: expectedChartVersion});
  }

  const matchingImageChart = matchingImageCharts.at(0);
  if (matchingImageChart !== undefined) {
    if (
      legacyMaintenanceReleaseVersionPattern.test(applicationVersion) &&
      legacyChartVersionPattern.test(matchingImageChart.version)
    ) {
      return Result.ok({kind: 'reuse', version: matchingImageChart.version});
    }

    return Result.err(
      new Error(
        `Image tag ${immutableImageTag} already exists in Helm chart ${matchingImageChart.version}, expected ${applicationVersion}`,
      ),
    );
  }

  if (legacyMaintenanceReleaseVersionPattern.test(applicationVersion)) {
    return Result.err(new Error(`Previously published release line chart for ${applicationVersion} was not found`));
  }

  return Result.ok({kind: 'publish', version: applicationVersion});
}

export function nextDevelopmentHelmChartVersion(
  options: NextDevelopmentHelmChartVersionOptions,
): Result<string, Error> {
  const {publishedChartVersions, sourceChartVersion} = options;

  if (!isNonEmptyString(sourceChartVersion) || semver.valid(sourceChartVersion) !== sourceChartVersion) {
    return Result.err(new Error('Source WebApp Helm chart version must be a valid SemVer version'));
  }

  const isSupportedSourceVersion =
    semver.prerelease(sourceChartVersion) === null || developmentChartVersionPattern.test(sourceChartVersion);
  if (!isSupportedSourceVersion) {
    return Result.err(
      new Error('Source WebApp Helm chart version must be stable or use the development pre.N namespace'),
    );
  }

  const developmentChartVersions = publishedChartVersions.filter(publishedChartVersion => {
    return developmentChartVersionPattern.test(publishedChartVersion);
  });
  let latestDevelopmentChartVersion: string = sourceChartVersion;

  for (const developmentChartVersion of developmentChartVersions) {
    if (semver.gt(developmentChartVersion, latestDevelopmentChartVersion)) {
      latestDevelopmentChartVersion = developmentChartVersion;
    }
  }

  if (developmentChartVersionPattern.test(latestDevelopmentChartVersion)) {
    const nextDevelopmentChartVersion = semver.inc(latestDevelopmentChartVersion, 'prerelease');

    if (nextDevelopmentChartVersion === null) {
      return Result.err(
        new Error(`Unable to increment development Helm chart version ${latestDevelopmentChartVersion}`),
      );
    }

    return Result.ok(nextDevelopmentChartVersion);
  }

  const nextMinorVersion = semver.inc(latestDevelopmentChartVersion, 'minor');
  if (nextMinorVersion === null) {
    return Result.err(
      new Error(`Unable to allocate a development Helm chart version from ${latestDevelopmentChartVersion}`),
    );
  }

  return Result.ok(`${nextMinorVersion}-pre.1`);
}

export function hasExpectedWireBuildsWebappFields(buildJson: unknown, expectedFields: WireBuildsWebappFields): boolean {
  if (!isRecord(buildJson) || !isRecord(buildJson.helmCharts)) {
    return false;
  }

  const webappEntry = buildJson.helmCharts.webapp;

  if (!isRecord(webappEntry) || !isRecord(webappEntry.meta)) {
    return false;
  }

  return (
    webappEntry.repo === expectedFields.repo &&
    webappEntry.version === expectedFields.version &&
    webappEntry.meta.appVersion === expectedFields.appVersion &&
    webappEntry.meta.commitURL === expectedFields.commitUrl &&
    webappEntry.meta.commit === expectedFields.commit
  );
}
