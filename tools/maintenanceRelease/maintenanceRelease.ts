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
import {Result} from 'true-myth';
import {isDefined, objectHasIn} from 'ts-extras';

import {
  parseMaintenanceApplicationTagName,
  validateMaintenanceApplicationVersion,
  validateMaintenanceLineKey,
  validateMaintenanceSource,
  validateMaintenanceTagName,
} from '../releaseMetadata/releaseMetadata.ts';
import type {
  MaintenanceApplicationTagName,
  MaintenanceLineKey,
  MaintenanceTagName,
} from '../releaseMetadata/releaseMetadata.ts';
import {compareWebAppVersions} from '../releaseMetadata/webappVersion.ts';

export type MaintenanceDistributionManifest = {
  readonly maintenanceTag: MaintenanceTagName | MaintenanceApplicationTagName;
  readonly maintenanceLineKey: MaintenanceLineKey;
  readonly sourceProductionTag?: string;
  readonly releaseTrack?: string;
  readonly distributionArtifactName: string;
  readonly maintenanceCommitSha: string;
  readonly artifactVersion: string;
  readonly artifactCommitSha: string;
  readonly ebsArtifactChecksum: string;
  readonly dockerContextArchiveChecksum: string;
  readonly sourceWorkflowRunId: string;
};

export type ValidateMaintenanceDistributionManifestOptions = {
  readonly manifest: unknown;
  readonly artifactMetadata: unknown;
  readonly expectedMaintenanceTag: string;
  readonly expectedMaintenanceLineKey?: string;
  readonly expectedApplicationVersion?: string;
  readonly expectedSourceProductionTag?: string;
  readonly expectedReleaseTrack?: string;
  readonly expectedDistributionArtifactName: string;
  readonly expectedMaintenanceCommitSha: string;
  readonly expectedSourceWorkflowRunId: string;
  readonly expectedEbsArtifactChecksum: string;
  readonly expectedDockerContextArchiveChecksum: string;
};

const legacyWebappChartRepository = 'https://s3-eu-west-1.amazonaws.com/public.wire.com/charts-webapp';
const wireBuildsVersionPattern =
  /^[vV]?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(\.(0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*))?$/u;
const sha256Pattern = /^[0-9a-f]{64}$/iu;
const fullCommitShaPattern = /^[0-9a-f]{40}$/iu;
const workflowRunIdPattern = /^[1-9]\d*$/u;
const maintenanceTagNumberSuffixPattern = /-maintenance\.[1-9]\d*$/u;
const distributionArtifactAttemptPattern = /^[1-9]\d*$/u;

export function validateMaintenanceWireBuildsBranch(branchName: string): Result<string, Error> {
  if (!isNonEmptyString(branchName)) {
    return Result.err(new Error('A wire-builds customer release branch must be provided'));
  }

  if (branchName === 'main' || branchName === 'dev') {
    return Result.err(new Error(`Maintenance distribution cannot update wire-builds/${branchName}`));
  }

  return Result.ok(branchName);
}

export function validateMaintenanceWireBuildsMetadata(buildJson: unknown): Result<void, Error> {
  if (!isPlainObject(buildJson)) {
    return Result.err(new Error('wire-builds build.json must be a JSON object'));
  }

  const wireBuildsVersionIsCompatible =
    isNonEmptyString(buildJson.version) && wireBuildsVersionPattern.test(buildJson.version);

  if (!wireBuildsVersionIsCompatible) {
    return Result.err(
      new Error('wire-builds build.json version must be a SemVer version supported by bump-prerelease'),
    );
  }

  if (!isPlainObject(buildJson.helmCharts) || !isPlainObject(buildJson.helmCharts.webapp)) {
    return Result.err(new Error('wire-builds build.json must contain a WebApp Helm chart entry'));
  }

  const webappChart = buildJson.helmCharts.webapp;

  if (webappChart.repo !== legacyWebappChartRepository) {
    return Result.err(
      new Error(`wire-builds WebApp chart must use the legacy S3 Helm repository: ${legacyWebappChartRepository}`),
    );
  }

  const webappMetadataContainsDigest = isPlainObject(webappChart.meta) && objectHasIn(webappChart.meta, 'digest');

  if (webappMetadataContainsDigest) {
    return Result.err(
      new Error('wire-builds WebApp chart digest metadata cannot be replaced by the legacy S3 updater'),
    );
  }

  return Result.ok(undefined);
}

export function maintenanceLineKeyFromTag(maintenanceTag: string): Result<MaintenanceLineKey, Error> {
  const maintenanceTagResult = validateMaintenanceTagName(maintenanceTag);

  if (maintenanceTagResult.isErr) {
    return Result.err(maintenanceTagResult.error);
  }

  const maintenanceLineKey = maintenanceTag.replace(maintenanceTagNumberSuffixPattern, '');

  return validateMaintenanceLineKey(maintenanceLineKey);
}

export type ExpectedMaintenanceDistributionIdentity = {
  readonly maintenanceTag: MaintenanceTagName | MaintenanceApplicationTagName;
  readonly maintenanceLineKey: MaintenanceLineKey;
  readonly applicationVersion: string;
  readonly isSemVerMaintenanceTag: boolean;
  readonly sourceProductionTag?: string;
  readonly releaseTrack?: string;
};

type ResolveExpectedMaintenanceDistributionIdentityOptions = {
  readonly maintenanceTag: string;
  readonly maintenanceLineKey?: string;
  readonly applicationVersion?: string;
  readonly sourceProductionTag?: string;
  readonly releaseTrack?: string;
};

export function resolveExpectedMaintenanceDistributionIdentity(
  options: ResolveExpectedMaintenanceDistributionIdentityOptions,
): Result<ExpectedMaintenanceDistributionIdentity, Error> {
  const legacyMaintenanceTagResult = validateMaintenanceTagName(options.maintenanceTag);

  if (legacyMaintenanceTagResult.isOk) {
    const maintenanceLineKeyResult = maintenanceLineKeyFromTag(legacyMaintenanceTagResult.value);

    if (maintenanceLineKeyResult.isErr) {
      return Result.err(maintenanceLineKeyResult.error);
    }

    if (isDefined(options.maintenanceLineKey) && options.maintenanceLineKey !== maintenanceLineKeyResult.value) {
      return Result.err(new Error('Maintenance line key does not match the legacy maintenance tag'));
    }

    if (isDefined(options.applicationVersion) && options.applicationVersion !== legacyMaintenanceTagResult.value) {
      return Result.err(new Error('Application version does not match the legacy maintenance tag'));
    }

    return Result.ok({
      maintenanceTag: legacyMaintenanceTagResult.value,
      maintenanceLineKey: maintenanceLineKeyResult.value,
      applicationVersion: legacyMaintenanceTagResult.value,
      isSemVerMaintenanceTag: false,
      sourceProductionTag: options.sourceProductionTag,
    });
  }

  const applicationTagResult = parseMaintenanceApplicationTagName(options.maintenanceTag);

  if (applicationTagResult.isErr) {
    return Result.err(applicationTagResult.error);
  }

  if (!isDefined(options.maintenanceLineKey) || !isDefined(options.sourceProductionTag)) {
    return Result.err(
      new Error('SemVer maintenance distribution requires an explicit maintenance line and source Production tag'),
    );
  }

  const maintenanceLineKeyResult = validateMaintenanceLineKey(options.maintenanceLineKey);

  if (maintenanceLineKeyResult.isErr) {
    return Result.err(maintenanceLineKeyResult.error);
  }

  const sourceProductionTagResult = validateMaintenanceSource(
    maintenanceLineKeyResult.value,
    options.sourceProductionTag,
  );

  if (sourceProductionTagResult.isErr) {
    return Result.err(sourceProductionTagResult.error);
  }

  if (maintenanceLineKeyResult.value !== `${options.sourceProductionTag}-track`) {
    return Result.err(new Error('SemVer maintenance release requires the generated source track key'));
  }

  if (!sourceProductionTagResult.value.startsWith('v')) {
    return Result.err(new Error('SemVer maintenance tags require a stable SemVer source Production tag'));
  }

  const sourceVersionComponents = sourceProductionTagResult.value.slice(1).split('.');
  const targetVersionComponents = applicationTagResult.value.stableVersion.split('.');
  const sourceMajorVersion = sourceVersionComponents.at(0);
  const sourceMinorVersion = sourceVersionComponents.at(1);
  const targetMajorVersion = targetVersionComponents.at(0);
  const targetMinorVersion = targetVersionComponents.at(1);

  if (
    !isDefined(sourceMajorVersion) ||
    !isDefined(sourceMinorVersion) ||
    !isDefined(targetMajorVersion) ||
    !isDefined(targetMinorVersion) ||
    sourceMajorVersion !== targetMajorVersion ||
    sourceMinorVersion !== targetMinorVersion
  ) {
    return Result.err(new Error('Maintenance application version must stay within the source release series'));
  }

  const applicationVersionComparisonResult = compareWebAppVersions(
    applicationTagResult.value.stableVersion,
    sourceProductionTagResult.value.slice(1),
  );

  if (applicationVersionComparisonResult.isErr) {
    return Result.err(applicationVersionComparisonResult.error);
  }

  if (applicationVersionComparisonResult.value <= 0) {
    return Result.err(new Error('Maintenance application version must be newer than its source Production release'));
  }

  const expectedReleaseTrack = `release/${sourceMajorVersion}.${sourceMinorVersion}`;

  if (options.releaseTrack !== expectedReleaseTrack) {
    return Result.err(new Error(`Maintenance release track must be ${expectedReleaseTrack}`));
  }

  const applicationVersion = options.applicationVersion ?? applicationTagResult.value.applicationVersion;
  const applicationVersionResult = validateMaintenanceApplicationVersion(applicationVersion);

  if (applicationVersionResult.isErr) {
    return Result.err(applicationVersionResult.error);
  }

  if (applicationVersionResult.value !== applicationTagResult.value.applicationVersion) {
    return Result.err(new Error('Application version does not match the SemVer maintenance tag'));
  }

  return Result.ok({
    maintenanceTag: applicationTagResult.value.tagName,
    maintenanceLineKey: maintenanceLineKeyResult.value,
    applicationVersion: applicationVersionResult.value,
    isSemVerMaintenanceTag: true,
    sourceProductionTag: sourceProductionTagResult.value,
    releaseTrack: expectedReleaseTrack,
  });
}

export function validateMaintenanceDistributionArtifactName(
  distributionArtifactName: string,
  maintenanceTag: string,
): Result<string, Error> {
  const maintenanceTagResult = validateMaintenanceTagName(maintenanceTag);
  const applicationTagResult = parseMaintenanceApplicationTagName(maintenanceTag);
  const invalidMaintenanceTag = maintenanceTagResult.isErr && applicationTagResult.isErr;

  if (invalidMaintenanceTag) {
    return Result.err(new Error(`Invalid maintenance tag name: ${maintenanceTag}`));
  }

  const expectedArtifactPrefix = `maintenance-distribution-${maintenanceTag}-`;

  if (!distributionArtifactName.startsWith(expectedArtifactPrefix)) {
    return Result.err(new Error('Maintenance distribution artifact name does not match its immutable tag'));
  }

  const artifactAttempt = distributionArtifactName.slice(expectedArtifactPrefix.length);
  const artifactAttemptMatchesPattern = distributionArtifactAttemptPattern.test(artifactAttempt);

  if (!artifactAttemptMatchesPattern) {
    return Result.err(new Error('Maintenance distribution artifact name must include a positive workflow attempt'));
  }

  return Result.ok(distributionArtifactName);
}

function readNonEmptyMaintenanceManifestProperty(
  manifestObject: Record<string, unknown>,
  propertyName: string,
): string | undefined {
  const propertyValue = manifestObject[propertyName];

  if (!isNonEmptyString(propertyValue)) {
    return undefined;
  }

  return propertyValue;
}

export function validateMaintenanceDistributionManifest(
  options: ValidateMaintenanceDistributionManifestOptions,
): Result<MaintenanceDistributionManifest, Error> {
  const expectedIdentityResult = resolveExpectedMaintenanceDistributionIdentity({
    maintenanceTag: options.expectedMaintenanceTag,
    maintenanceLineKey: options.expectedMaintenanceLineKey,
    applicationVersion: options.expectedApplicationVersion,
    sourceProductionTag: options.expectedSourceProductionTag,
    releaseTrack: options.expectedReleaseTrack,
  });

  if (expectedIdentityResult.isErr) {
    return Result.err(expectedIdentityResult.error);
  }

  const expectedIdentity = expectedIdentityResult.value;

  if (!isPlainObject(options.manifest)) {
    return Result.err(new Error('Maintenance distribution manifest must be a JSON object'));
  }

  if (!isPlainObject(options.artifactMetadata)) {
    return Result.err(new Error('Maintenance Docker context build metadata must be a JSON object'));
  }

  const manifest = options.manifest;
  const artifactMetadata = options.artifactMetadata;
  const manifestMaintenanceTag = readNonEmptyMaintenanceManifestProperty(manifest, 'maintenanceTag');
  const manifestMaintenanceLineKey = readNonEmptyMaintenanceManifestProperty(manifest, 'maintenanceLineKey');
  const manifestSourceProductionTag = readNonEmptyMaintenanceManifestProperty(manifest, 'sourceProductionTag');
  const manifestReleaseTrack = readNonEmptyMaintenanceManifestProperty(manifest, 'releaseTrack');
  const manifestDistributionArtifactName = readNonEmptyMaintenanceManifestProperty(
    manifest,
    'distributionArtifactName',
  );
  const maintenanceCommitSha = readNonEmptyMaintenanceManifestProperty(manifest, 'maintenanceCommitSha');
  const artifactVersion = readNonEmptyMaintenanceManifestProperty(manifest, 'artifactVersion');
  const artifactCommitSha = readNonEmptyMaintenanceManifestProperty(manifest, 'artifactCommitSha');
  const ebsArtifactChecksum = readNonEmptyMaintenanceManifestProperty(manifest, 'ebsArtifactChecksum');
  const dockerContextArchiveChecksum = readNonEmptyMaintenanceManifestProperty(
    manifest,
    'dockerContextArchiveChecksum',
  );
  const sourceWorkflowRunId = readNonEmptyMaintenanceManifestProperty(manifest, 'sourceWorkflowRunId');
  const expectedMaintenanceCommitShaIsValid = fullCommitShaPattern.test(options.expectedMaintenanceCommitSha);
  const expectedSourceWorkflowRunIdIsValid = workflowRunIdPattern.test(options.expectedSourceWorkflowRunId);

  if (manifestMaintenanceTag !== expectedIdentity.maintenanceTag) {
    return Result.err(new Error('Maintenance distribution manifest tag does not match the requested tag'));
  }

  if (manifestMaintenanceLineKey !== expectedIdentity.maintenanceLineKey) {
    return Result.err(new Error('Maintenance distribution manifest line key does not match the validated line'));
  }

  if (
    isDefined(expectedIdentity.sourceProductionTag) &&
    isDefined(manifestSourceProductionTag) &&
    manifestSourceProductionTag !== expectedIdentity.sourceProductionTag
  ) {
    return Result.err(new Error('Maintenance distribution manifest source Production tag does not match the tag'));
  }

  if (expectedIdentity.isSemVerMaintenanceTag && manifestSourceProductionTag !== expectedIdentity.sourceProductionTag) {
    return Result.err(new Error('SemVer maintenance distribution manifest must record its source Production tag'));
  }

  if (expectedIdentity.isSemVerMaintenanceTag && manifestReleaseTrack !== expectedIdentity.releaseTrack) {
    return Result.err(new Error('SemVer maintenance distribution manifest must record its release track'));
  }

  const validatedDistributionArtifactName = validateMaintenanceDistributionArtifactName(
    options.expectedDistributionArtifactName,
    expectedIdentity.maintenanceTag,
  );

  if (validatedDistributionArtifactName.isErr) {
    return Result.err(validatedDistributionArtifactName.error);
  }

  if (manifestDistributionArtifactName !== validatedDistributionArtifactName.value) {
    return Result.err(new Error('Maintenance distribution manifest artifact name does not match its source run'));
  }

  if (!expectedMaintenanceCommitShaIsValid || maintenanceCommitSha !== options.expectedMaintenanceCommitSha) {
    return Result.err(new Error('Maintenance distribution manifest commit does not match the immutable tag'));
  }

  if (
    artifactVersion !== expectedIdentity.applicationVersion ||
    artifactMetadata.version !== expectedIdentity.applicationVersion
  ) {
    return Result.err(new Error('Maintenance distribution artifact version does not match the application version'));
  }

  if (
    artifactCommitSha !== options.expectedMaintenanceCommitSha ||
    artifactMetadata.commit !== options.expectedMaintenanceCommitSha
  ) {
    return Result.err(new Error('Maintenance distribution artifact commit does not match the immutable tag'));
  }

  const ebsArtifactChecksumIsValid = sha256Pattern.test(ebsArtifactChecksum ?? '');

  if (!ebsArtifactChecksumIsValid || ebsArtifactChecksum !== options.expectedEbsArtifactChecksum) {
    return Result.err(new Error('Maintenance EBS artifact checksum does not match its validated identity'));
  }

  const dockerContextArchiveChecksumIsValid = sha256Pattern.test(dockerContextArchiveChecksum ?? '');

  if (
    !dockerContextArchiveChecksumIsValid ||
    dockerContextArchiveChecksum !== options.expectedDockerContextArchiveChecksum
  ) {
    return Result.err(new Error('Maintenance Docker context checksum does not match its immutable tag metadata'));
  }

  if (!expectedSourceWorkflowRunIdIsValid || sourceWorkflowRunId !== options.expectedSourceWorkflowRunId) {
    return Result.err(new Error('Maintenance distribution artifact does not belong to the tagged source workflow run'));
  }

  return Result.ok({
    maintenanceTag: expectedIdentity.maintenanceTag,
    maintenanceLineKey: expectedIdentity.maintenanceLineKey,
    sourceProductionTag: expectedIdentity.sourceProductionTag,
    releaseTrack: expectedIdentity.releaseTrack,
    distributionArtifactName: validatedDistributionArtifactName.value,
    maintenanceCommitSha,
    artifactVersion,
    artifactCommitSha,
    ebsArtifactChecksum,
    dockerContextArchiveChecksum,
    sourceWorkflowRunId,
  });
}
