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

import {
  hasExpectedWireBuildsWebappFields,
  nextDevelopmentHelmChartVersion,
  selectHelmChartVersion,
  validateHelmReleaseImageIdentity,
  validateProductionDistributionManifest,
} from './productionDistribution.ts';
import type {WireBuildsWebappFields} from './productionDistribution.ts';
import {describe, expect, it} from 'vitest';

const expectedProductionTag = 'v1.1.0';
const expectedReleaseCommitSha = '1234567890abcdef1234567890abcdef12345678';
const expectedApplicationReleaseVersion = '1.2.2-rc.1';
const expectedReleaseImageTag = 'v1.2.2-rc.1-v0.34.9-0-1234567';
const expectedWireBuildsFields: WireBuildsWebappFields = {
  version: expectedApplicationReleaseVersion,
  repo: 'https://s3-eu-west-1.amazonaws.com/public.wire.com/charts-webapp',
  appVersion: expectedReleaseImageTag,
  commitUrl: `https://github.com/wireapp/wire-webapp/commit/${expectedReleaseCommitSha}`,
  commit: expectedReleaseCommitSha,
};

function createValidDistributionManifest(artifactVersion = '1.1.0'): Record<string, unknown> {
  return {
    productionTag: null,
    releaseIdentifier: '1.1.0',
    releaseCommitSha: expectedReleaseCommitSha,
    artifactVersion,
    cloudArtifactChecksum: 'a'.repeat(64),
    sourceRunId: '12345',
    sourceRunAttempt: '1',
  };
}

function createValidArtifactMetadata(version = '1.1.0'): Record<string, string> {
  return {
    version,
    assetVersion: `${version}-1234567`,
    commit: expectedReleaseCommitSha,
    builtAt: '2026-10-06T06:18:03.123Z',
  };
}

function getUnrelatedWireBuildsState(buildJson: Record<string, unknown>): string {
  return execFileSync('jq', ['-S', '-c', 'del(.version, .helmCharts.webapp)'], {
    encoding: 'utf8',
    input: `${JSON.stringify(buildJson)}\n`,
  }).trim();
}

describe('production distribution decisions', () => {
  it('accepts a SemVer Production tag when the artifact version matches', () => {
    const actualManifest = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest: createValidDistributionManifest(),
      productionTag: 'v1.1.0',
      productionTagCommitSha: expectedReleaseCommitSha,
      expectedCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualManifest.isOk);
    expect(actualManifest.value.releaseVersion).toBe('1.1.0');
    expect(actualManifest.value.artifactVersion).toBe('1.1.0');
  });

  it('rejects a SemVer Production tag when the artifact version is a different WebApp version', () => {
    const mismatchingVersion = '1.1.1';
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(mismatchingVersion),
      manifest: createValidDistributionManifest(mismatchingVersion),
      productionTag: 'v1.1.0',
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);
    expect(actualValidation.error.message).toBe('Distribution artifact version does not match the release version');
  });

  it('rejects a legacy date artifact version for a SemVer Production tag', () => {
    const legacyArtifactVersion = '2026.10.06.06.18.03';
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: {version: legacyArtifactVersion, commit: expectedReleaseCommitSha},
      manifest: createValidDistributionManifest(legacyArtifactVersion),
      productionTag: 'v1.1.0',
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);
    expect(actualValidation.error.message).toBe('Distribution artifact metadata is invalid');
  });

  it('validates the Production identity and distribution manifest together', () => {
    const actualManifest = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      expectedCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualManifest.isOk);

    expect(actualManifest.value.releaseCommitSha).toBe(expectedReleaseCommitSha);
    expect(actualManifest.value.cloudArtifactChecksum).toHaveLength(64);
  });

  it('rejects a new artifact whose commit differs from the Production tag', () => {
    const mismatchingCommit = 'fedcba9876543210fedcba9876543210fedcba98';
    const artifactMetadata = {
      ...createValidArtifactMetadata(),
      assetVersion: '1.1.0-fedcba9',
      commit: mismatchingCommit,
    };

    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata,
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);

    expect(actualValidation.error.message).toBe(
      'Distribution artifact commit does not match the Production tag commit',
    );
  });

  it('rejects artifact metadata with builtAt but no assetVersion', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: {
        version: '1.1.0',
        commit: expectedReleaseCommitSha,
        builtAt: '2026-07-20T06:18:03.123Z',
      },
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);

    expect(actualValidation.error.message).toBe('Distribution artifact metadata is invalid');
  });

  it('rejects artifact metadata with assetVersion but no builtAt', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: {
        version: '1.1.0',
        assetVersion: '1.1.0-1234567',
        commit: expectedReleaseCommitSha,
      },
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);

    expect(actualValidation.error.message).toBe('Distribution artifact metadata is invalid');
  });

  it('rejects incomplete new artifact metadata instead of treating it as legacy', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: {
        version: '1.1.0',
        commit: expectedReleaseCommitSha,
      },
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    nodeAssert(actualValidation.isErr);

    expect(actualValidation.error.message).toBe('Distribution artifact metadata is invalid');
  });

  it.each(['2026-07-15-production.1', '2026-10-06.1-production'])(
    'rejects a pre-SemVer Production tag %s',
    productionTag => {
      const actualValidation = validateProductionDistributionManifest({
        artifactMetadata: createValidArtifactMetadata(),
        manifest: createValidDistributionManifest(),
        productionTag,
        productionTagCommitSha: expectedReleaseCommitSha,
        sourceRunId: '12345',
      });

      expect(actualValidation.isErr).toBe(true);
    },
  );

  it('rejects a manifest whose release commit differs from the tag commit', () => {
    const manifest = createValidDistributionManifest();
    manifest.releaseCommitSha = 'fedcba0987654321fedcba0987654321fedcba09';

    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest,
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      sourceRunId: '12345',
    });

    expect(actualValidation.isErr).toBe(true);
  });

  it('rejects an empty expected commit when the caller supplies one', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      expectedCommitSha: '',
      sourceRunId: '12345',
    });

    expect(actualValidation.isErr).toBe(true);
  });

  it('rejects an expected commit that differs from the Production tag', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      expectedCommitSha: 'fedcba0987654321fedcba0987654321fedcba09',
      sourceRunId: '12345',
    });

    expect(actualValidation.isErr).toBe(true);
  });

  it('rejects a manifest from a different source workflow run', () => {
    const actualValidation = validateProductionDistributionManifest({
      artifactMetadata: createValidArtifactMetadata(),
      manifest: createValidDistributionManifest(),
      productionTag: expectedProductionTag,
      productionTagCommitSha: expectedReleaseCommitSha,
      expectedCommitSha: expectedReleaseCommitSha,
      sourceRunId: '67890',
    });

    expect(actualValidation.isErr).toBe(true);
  });

  it('reuses the only Helm chart with the immutable image tag as appVersion', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [
        {version: '0.8.0-pre.3174', appVersion: 'old-image'},
        {version: expectedApplicationReleaseVersion, appVersion: expectedReleaseImageTag},
      ],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    nodeAssert(actualSelection.isOk);

    expect(actualSelection.value).toEqual({kind: 'reuse', version: expectedApplicationReleaseVersion});
  });

  it('uses the exact GA application version for a new Helm chart', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [],
      applicationVersion: '1.7.0',
      immutableImageTag: 'v1.7.0-v0.34.9-0-1234567',
    });

    nodeAssert(actualSelection.isOk);
    expect(actualSelection.value).toEqual({kind: 'publish', version: '1.7.0'});
  });

  it('reuses the verified release-line chart while aligning a new GA chart against the same inventory', () => {
    const publishedCharts = [{version: '0.8.0-pre.4442', appVersion: 'v1.2.2-v0.34.9-0-a2f5b78'}];
    const historicalReleaseSelection = selectHelmChartVersion({
      publishedCharts,
      applicationVersion: '1.2.2',
      immutableImageTag: 'v1.2.2-v0.34.9-0-a2f5b78',
    });
    const newReleaseSelection = selectHelmChartVersion({
      publishedCharts,
      applicationVersion: '1.2.3',
      immutableImageTag: 'v1.2.3-v0.34.9-0-1234567',
    });

    nodeAssert(historicalReleaseSelection.isOk);
    expect(historicalReleaseSelection.value).toEqual({
      kind: 'reuse',
      version: '0.8.0-pre.4442',
      expectedArchiveSha256: '7718ed7e04120d2a024bdb685a910a6ea09f23c55a4956688bb0677c74d674ba',
    });
    nodeAssert(newReleaseSelection.isOk);
    expect(newReleaseSelection.value).toEqual({kind: 'publish', version: '1.2.3'});
  });

  it('reuses the Helm chart whose appVersion matches the maintenance image identity', () => {
    const maintenanceImageTag = 'v1.2.1-airgap-a-maintenance.1-v0.34.9-0-1234567';
    const maintenanceChartVersion = '0.8.0-pre.3714';
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: maintenanceChartVersion, appVersion: maintenanceImageTag}],
      applicationVersion: 'v1.2.1-airgap-a-maintenance.1',
      immutableImageTag: maintenanceImageTag,
    });

    nodeAssert(actualSelection.isOk);
    expect(actualSelection.value).toEqual({kind: 'reuse', version: maintenanceChartVersion});
  });

  it('requires a fresh Helm chart when no published chart matches', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: '0.8.0-pre.3174', appVersion: 'old-image'}],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    nodeAssert(actualSelection.isOk);

    expect(actualSelection.value).toEqual({kind: 'publish', version: expectedApplicationReleaseVersion});
  });

  it('rejects ambiguous Helm publication state', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [
        {version: '0.8.0-pre.3174', appVersion: expectedReleaseImageTag},
        {version: '0.8.0-pre.3175', appVersion: expectedReleaseImageTag},
      ],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it.each([
    {applicationVersion: undefined, immutableImageTag: expectedReleaseImageTag},
    {applicationVersion: '', immutableImageTag: expectedReleaseImageTag},
    {applicationVersion: '1.2.2-rc.0', immutableImageTag: expectedReleaseImageTag},
    {applicationVersion: '1.2.2-rc.01', immutableImageTag: expectedReleaseImageTag},
    {applicationVersion: 'v1.2.2-rc.1', immutableImageTag: expectedReleaseImageTag},
    {applicationVersion: expectedApplicationReleaseVersion, immutableImageTag: ''},
  ])('rejects invalid or incomplete release image identity', options => {
    const actualValidation = validateHelmReleaseImageIdentity(options);

    expect(actualValidation.isErr).toBe(true);
  });

  it('reuses the pinned v1.0.0 chart only when its image matches the validated Docker image', () => {
    const pinnedHistoricalImageTag = '2026-10-06.1-production-v0.34.9-0-2dc009e';
    const actualValidation = validateHelmReleaseImageIdentity({
      applicationVersion: '1.0.0',
      immutableImageTag: pinnedHistoricalImageTag,
    });
    const exactChartSelection = selectHelmChartVersion({
      publishedCharts: [{version: '0.8.0-pre.3789', appVersion: pinnedHistoricalImageTag}],
      applicationVersion: '1.0.0',
      immutableImageTag: pinnedHistoricalImageTag,
    });
    const mismatchingImageTag = 'v1.0.0-v0.34.9-0-1234567';
    const mismatchingImageValidation = validateHelmReleaseImageIdentity({
      applicationVersion: '1.0.0',
      immutableImageTag: mismatchingImageTag,
    });
    const mismatchingIndexedChartSelection = selectHelmChartVersion({
      publishedCharts: [{version: '0.8.0-pre.3789', appVersion: 'different-immutable-image'}],
      applicationVersion: '1.0.0',
      immutableImageTag: pinnedHistoricalImageTag,
    });

    expect(actualValidation.isOk).toBe(true);
    nodeAssert(exactChartSelection.isOk);
    expect(exactChartSelection.value).toEqual({
      kind: 'reuse',
      version: '0.8.0-pre.3789',
      expectedArchiveSha256: '22137b346446b1751585d98e921c0c65d3dd6e46048891959ec104c0c94058e5',
    });
    expect(mismatchingImageValidation.isErr).toBe(true);
    if (mismatchingImageValidation.isErr) {
      expect(mismatchingImageValidation.error.message).toContain(pinnedHistoricalImageTag);
    }
    expect(mismatchingIndexedChartSelection.isErr).toBe(true);
  });

  it('reuses the verified legacy chart for an already published historical release', () => {
    const expectedLegacyChartVersion = '0.8.0-pre.4384';
    const expectedLegacyImageTag = 'v1.6.0-v0.34.9-0-a2fb550';
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: expectedLegacyChartVersion, appVersion: expectedLegacyImageTag}],
      applicationVersion: '1.6.0',
      immutableImageTag: expectedLegacyImageTag,
    });

    nodeAssert(actualSelection.isOk);
    expect(actualSelection.value).toEqual({
      kind: 'reuse',
      version: expectedLegacyChartVersion,
      expectedArchiveSha256: '0150a2fa58c9726eb2630291fad7a53f788762c66fa6ac2bfe73a3601865e56b',
    });
  });

  it('rejects historical release repair when its original chart is missing', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [],
      applicationVersion: '1.6.0',
      immutableImageTag: 'v1.6.0-v0.34.9-0-a2fb550',
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it('rejects duplicate historical chart versions even when only one image matches', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [
        {version: '0.8.0-pre.4384', appVersion: 'v1.6.0-v0.34.9-0-a2fb550'},
        {version: '0.8.0-pre.4384', appVersion: 'different-image'},
      ],
      applicationVersion: '1.6.0',
      immutableImageTag: 'v1.6.0-v0.34.9-0-a2fb550',
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it('rejects a conflicting chart at the requested release version', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: expectedApplicationReleaseVersion, appVersion: 'different-image'}],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it('rejects the immutable image when it exists under an unexpected chart version', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: '1.2.3', appVersion: expectedReleaseImageTag}],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it('rejects a prerelease chart for a new release even when its image tag matches', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: '0.8.0-pre.4442', appVersion: expectedReleaseImageTag}],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    expect(actualSelection.isErr).toBe(true);
  });

  it('reuses an aligned chart after partial publication', () => {
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: expectedApplicationReleaseVersion, appVersion: expectedReleaseImageTag}],
      applicationVersion: expectedApplicationReleaseVersion,
      immutableImageTag: expectedReleaseImageTag,
    });

    nodeAssert(actualSelection.isOk);
    expect(actualSelection.value).toEqual({kind: 'reuse', version: expectedApplicationReleaseVersion});
  });

  it('allows old maintenance releases to reuse only an existing exact image chart', () => {
    const maintenanceVersion = 'v1.2.1-airgap-a-maintenance.1';
    const maintenanceImageTag = 'v1.2.1-airgap-a-maintenance.1-v0.34.9-0-1234567';
    const actualSelection = selectHelmChartVersion({
      publishedCharts: [{version: '0.8.0-pre.3714', appVersion: maintenanceImageTag}],
      applicationVersion: maintenanceVersion,
      immutableImageTag: maintenanceImageTag,
    });

    nodeAssert(actualSelection.isOk);
    expect(actualSelection.value).toEqual({kind: 'reuse', version: '0.8.0-pre.3714'});
  });

  it('allocates development charts from pre.N versions while ignoring stable and release candidate charts', () => {
    const actualChartVersion = nextDevelopmentHelmChartVersion({
      publishedChartVersions: ['0.8.0-pre.4440', '1.2.2-rc.1', '1.2.2', '1.7.0', '0.8.0-pre.4441'],
      sourceChartVersion: '0.6.0',
    });

    nodeAssert(actualChartVersion.isOk);
    expect(actualChartVersion.value).toBe('0.8.0-pre.4442');
  });

  it('starts development allocation from the chart source when no pre.N chart exists', () => {
    const actualChartVersion = nextDevelopmentHelmChartVersion({
      publishedChartVersions: ['1.2.2-rc.1', '1.2.2', '1.7.0'],
      sourceChartVersion: '0.6.0',
    });

    nodeAssert(actualChartVersion.isOk);
    expect(actualChartVersion.value).toBe('0.7.0-pre.1');
  });

  it('rejects a development source version outside the stable or pre.N namespaces', () => {
    const actualChartVersion = nextDevelopmentHelmChartVersion({
      publishedChartVersions: ['0.8.0-pre.4441'],
      sourceChartVersion: '0.8.0-rc.1',
    });

    expect(actualChartVersion.isErr).toBe(true);
  });

  it('detects an exact wire-builds idempotent no-op without considering the top-level version', () => {
    const currentBuildJson = {
      version: '1.0.0-154',
      helmCharts: {
        webapp: {
          repo: expectedWireBuildsFields.repo,
          version: expectedWireBuildsFields.version,
          meta: {
            appVersion: expectedWireBuildsFields.appVersion,
            commitURL: expectedWireBuildsFields.commitUrl,
            commit: expectedWireBuildsFields.commit,
          },
        },
        'wire-server': {
          version: '5.34.0',
        },
      },
    };

    const actualIsCurrent = hasExpectedWireBuildsWebappFields(currentBuildJson, expectedWireBuildsFields);

    expect(actualIsCurrent).toBe(true);
  });

  it('rejects a build.json without helmCharts', () => {
    const actualIsCurrent = hasExpectedWireBuildsWebappFields({version: '1.0.0-154'}, expectedWireBuildsFields);

    expect(actualIsCurrent).toBe(false);
  });

  it('rejects a build.json without a WebApp entry', () => {
    const actualIsCurrent = hasExpectedWireBuildsWebappFields(
      {version: '1.0.0-154', helmCharts: {'wire-server': {version: '5.34.0'}}},
      expectedWireBuildsFields,
    );

    expect(actualIsCurrent).toBe(false);
  });

  it('rejects a build.json with incorrect nested WebApp metadata', () => {
    const currentBuildJson = {
      version: '1.0.0-154',
      helmCharts: {
        webapp: {
          repo: expectedWireBuildsFields.repo,
          version: expectedWireBuildsFields.version,
          meta: {
            appVersion: expectedWireBuildsFields.appVersion,
            commitURL: 'https://example.com/commit',
            commit: expectedWireBuildsFields.commit,
          },
        },
        'wire-server': {
          version: '5.34.0',
        },
      },
    };

    const actualIsCurrent = hasExpectedWireBuildsWebappFields(currentBuildJson, expectedWireBuildsFields);

    expect(actualIsCurrent).toBe(false);
  });

  it('allows only the build version and WebApp chart entry to change', () => {
    const currentBuildJson = {
      version: '1.0.0-154',
      helmCharts: {
        webapp: {version: '0.8.0-pre.3174'},
        'wire-server': {version: '5.34.0'},
      },
      metadata: {releaseChannel: 'production'},
    };
    const generatedBuildJson = {
      version: '1.0.0-155',
      helmCharts: {
        webapp: {version: expectedWireBuildsFields.version},
        'wire-server': {version: '5.34.0'},
      },
      metadata: {releaseChannel: 'production'},
    };

    expect(getUnrelatedWireBuildsState(generatedBuildJson)).toBe(getUnrelatedWireBuildsState(currentBuildJson));
  });

  it('detects an unrelated wire-builds change', () => {
    const currentBuildJson = {
      version: '1.0.0-154',
      helmCharts: {
        webapp: {version: '0.8.0-pre.3174'},
        'wire-server': {version: '5.34.0'},
      },
    };
    const generatedBuildJson = {
      version: '1.0.0-155',
      helmCharts: {
        webapp: {version: expectedWireBuildsFields.version},
        'wire-server': {version: '5.34.1'},
      },
    };

    expect(getUnrelatedWireBuildsState(generatedBuildJson)).not.toBe(getUnrelatedWireBuildsState(currentBuildJson));
  });
});
