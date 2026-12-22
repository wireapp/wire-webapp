/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

import {describe, expect, it} from 'vitest';

import {validateMaintenanceTrackRelease} from './maintenanceReleaseTrack.ts';
import type {MaintenanceTrackRelease, ValidateMaintenanceTrackReleaseOptions} from './maintenanceReleaseTrack.ts';
import {parseStableWebAppTagName} from '../releaseMetadata/webappReleaseIdentity.ts';
import type {StableWebAppRelease} from '../releaseMetadata/webappStableReleaseGit.ts';

const sourceCommitSha = '1'.repeat(40);
const earlierMaintenanceCommitSha = '2'.repeat(40);
const releaseCommitSha = '3'.repeat(40);
const newerProductionCommitSha = '4'.repeat(40);

function createStableRelease(tagName: string, commitSha: string): StableWebAppRelease {
  const parsedVersionResult = parseStableWebAppTagName(tagName);
  if (parsedVersionResult.isErr) {
    throw parsedVersionResult.error;
  }

  return {tagName, version: parsedVersionResult.value, commitSha};
}

function createMaintenanceRelease(options: {
  readonly applicationVersion: string;
  readonly commitSha: string;
  readonly releaseTrack?: string;
}): MaintenanceTrackRelease {
  const {applicationVersion, commitSha, releaseTrack = 'release/1.2'} = options;

  return {
    tagName: `v${applicationVersion}`,
    applicationVersion,
    releaseTrack,
    maintenanceLineKey: 'v1.2.1-track',
    sourceProductionTag: 'v1.2.1',
    commitSha,
  };
}

function createValidReleaseOptions(
  overrides: Partial<ValidateMaintenanceTrackReleaseOptions> = {},
): ValidateMaintenanceTrackReleaseOptions {
  return {
    releaseTrack: 'release/1.2',
    sourceProductionTag: 'v1.2.1',
    sourceCommitSha,
    applicationVersion: '1.2.2',
    releaseKind: 'ga',
    releaseCommitSha,
    regularProductionReleases: [
      createStableRelease('v1.2.1', sourceCommitSha),
      createStableRelease('v1.5.0', newerProductionCommitSha),
    ],
    regularReleaseReservations: [],
    maintenanceTrackReleases: [],
    cumulativeCommitShas: [sourceCommitSha, releaseCommitSha],
    ...overrides,
  };
}

describe('maintenance release track validation', () => {
  it.each([
    {applicationVersion: '1.2.2', releaseKind: 'ga'},
    {applicationVersion: '1.2.2-rc.1', releaseKind: 'prerelease'},
  ] as const)('accepts a direct $releaseKind release with $applicationVersion', ({applicationVersion, releaseKind}) => {
    const actualResult = validateMaintenanceTrackRelease(createValidReleaseOptions({applicationVersion, releaseKind}));

    expect(actualResult.isOk).toBe(true);
  });

  it('accepts the next pre-release number for the same stable patch version', () => {
    const previousPrerelease = createMaintenanceRelease({
      applicationVersion: '1.2.2-rc.1',
      commitSha: earlierMaintenanceCommitSha,
    });
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        applicationVersion: '1.2.2-rc.2',
        releaseKind: 'prerelease',
        maintenanceTrackReleases: [previousPrerelease],
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isOk).toBe(true);
  });

  it('accepts a stable release from the exact latest pre-release commit', () => {
    const previousPrereleases = [
      createMaintenanceRelease({applicationVersion: '1.2.2-rc.1', commitSha: earlierMaintenanceCommitSha}),
      createMaintenanceRelease({applicationVersion: '1.2.2-rc.2', commitSha: releaseCommitSha}),
    ];
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        maintenanceTrackReleases: previousPrereleases,
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isOk).toBe(true);
  });

  it('accepts a stable release from a reviewed descendant of the latest pre-release', () => {
    const previousPrerelease = createMaintenanceRelease({
      applicationVersion: '1.2.2-rc.1',
      commitSha: earlierMaintenanceCommitSha,
    });
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        maintenanceTrackReleases: [previousPrerelease],
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isOk).toBe(true);
  });

  it('accepts the next stable patch after a previously published stable maintenance release', () => {
    const previousStableRelease = createMaintenanceRelease({
      applicationVersion: '1.2.2',
      commitSha: earlierMaintenanceCommitSha,
    });
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        applicationVersion: '1.2.3',
        maintenanceTrackReleases: [previousStableRelease],
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isOk).toBe(true);
  });

  it.each([
    {
      description: 'the source Production version',
      applicationVersion: '1.2.1',
      releaseKind: 'ga',
      maintenanceTrackReleases: [],
    },
    {
      description: 'an already published pre-release number',
      applicationVersion: '1.2.2-rc.1',
      releaseKind: 'prerelease',
      maintenanceTrackReleases: [
        createMaintenanceRelease({applicationVersion: '1.2.2-rc.1', commitSha: earlierMaintenanceCommitSha}),
      ],
    },
    {
      description: 'a non-canonical application version',
      applicationVersion: '1.2.2-rc.01',
      releaseKind: 'prerelease',
      maintenanceTrackReleases: [],
    },
  ] as const)('rejects $description', ({applicationVersion, releaseKind, maintenanceTrackReleases}) => {
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({applicationVersion, releaseKind, maintenanceTrackReleases}),
    );

    expect(actualResult.isErr).toBe(true);
  });

  it('rejects a repeated stable release from an unchanged commit', () => {
    const previousStableRelease = createMaintenanceRelease({applicationVersion: '1.2.2', commitSha: releaseCommitSha});
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        applicationVersion: '1.2.3',
        maintenanceTrackReleases: [previousStableRelease],
        cumulativeCommitShas: [sourceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isErr).toBe(true);
    expect(actualResult.isErr && actualResult.error.message).toContain('already been published');
  });

  it('rejects a version collision with regular Production history or an active release reservation', () => {
    const collidingProductionRelease = createStableRelease('v1.2.2', earlierMaintenanceCommitSha);
    const productionCollisionResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        regularProductionReleases: [
          ...createValidReleaseOptions().regularProductionReleases,
          collidingProductionRelease,
        ],
      }),
    );
    const reservationCollisionResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({regularReleaseReservations: ['1.2.2']}),
    );

    expect(productionCollisionResult.isErr).toBe(true);
    expect(reservationCollisionResult.isErr).toBe(true);
  });

  it('rejects a divergent maintenance track or a different source Production release', () => {
    const divergentTrackRelease = createMaintenanceRelease({
      applicationVersion: '1.2.2-rc.1',
      commitSha: earlierMaintenanceCommitSha,
      releaseTrack: 'release/1.2.1',
    });
    const divergentTrackResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        applicationVersion: '1.2.3-rc.1',
        releaseKind: 'prerelease',
        maintenanceTrackReleases: [divergentTrackRelease],
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );
    const differentSourceResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        maintenanceTrackReleases: [
          {
            ...createMaintenanceRelease({applicationVersion: '1.2.2', commitSha: earlierMaintenanceCommitSha}),
            sourceProductionTag: 'v1.2.0',
          },
        ],
        cumulativeCommitShas: [sourceCommitSha, earlierMaintenanceCommitSha, releaseCommitSha],
      }),
    );

    expect(divergentTrackResult.isErr).toBe(true);
    expect(differentSourceResult.isErr).toBe(true);
  });

  it('rejects a non-cumulative source or missing previous maintenance commit', () => {
    const previousStableRelease = createMaintenanceRelease({
      applicationVersion: '1.2.2',
      commitSha: earlierMaintenanceCommitSha,
    });
    const missingSourceResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({cumulativeCommitShas: [releaseCommitSha]}),
    );
    const missingPreviousReleaseResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        applicationVersion: '1.2.3',
        maintenanceTrackReleases: [previousStableRelease],
        cumulativeCommitShas: [sourceCommitSha, releaseCommitSha],
      }),
    );

    expect(missingSourceResult.isErr).toBe(true);
    expect(missingPreviousReleaseResult.isErr).toBe(true);
  });

  it('rejects a stable release that omits its previous pre-release commit', () => {
    const previousPrerelease = createMaintenanceRelease({
      applicationVersion: '1.2.2-rc.1',
      commitSha: earlierMaintenanceCommitSha,
    });
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        maintenanceTrackReleases: [previousPrerelease],
        cumulativeCommitShas: [sourceCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isErr).toBe(true);
  });

  it('rejects a source release that is not the latest regular release in its series', () => {
    const newerProductionRelease = createStableRelease('v1.2.2', earlierMaintenanceCommitSha);
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        regularProductionReleases: [...createValidReleaseOptions().regularProductionReleases, newerProductionRelease],
      }),
    );

    expect(actualResult.isErr).toBe(true);
    expect(actualResult.isErr && actualResult.error.message).toContain('not the latest release');
  });

  it('rejects a maintenance track that is not historical', () => {
    const actualResult = validateMaintenanceTrackRelease(
      createValidReleaseOptions({
        releaseTrack: 'release/1.5',
        sourceProductionTag: 'v1.5.0',
        sourceCommitSha: newerProductionCommitSha,
        applicationVersion: '1.5.1',
        regularProductionReleases: [
          createStableRelease('v1.2.1', sourceCommitSha),
          createStableRelease('v1.5.0', newerProductionCommitSha),
        ],
        cumulativeCommitShas: [newerProductionCommitSha, releaseCommitSha],
      }),
    );

    expect(actualResult.isErr).toBe(true);
  });
});
