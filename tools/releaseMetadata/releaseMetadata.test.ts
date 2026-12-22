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

import {
  createMaintenanceBranchName,
  createMaintenanceApplicationTagName,
  createNextMaintenanceTagName,
  parseMaintenanceApplicationTagName,
  validateMaintenanceBranchName,
  validateMaintenanceLineKey,
  validateMaintenanceSource,
  validateMaintenanceTagName,
} from './releaseMetadata.ts';
import {resolveWebappBuildVersion} from './webappProductionRelease.ts';
import {describe, expect, it} from 'vitest';

describe('releaseMetadata', () => {
  it.each(['v1.1.0-airgap-a', 'v1.2.0-airgap-hotfix'])(
    'validateMaintenanceLineKey() accepts valid maintenance line key "%s"',
    maintenanceLineKey => {
      const actualMaintenanceLineKey = validateMaintenanceLineKey(maintenanceLineKey);

      nodeAssert(actualMaintenanceLineKey.isOk);

      expect(actualMaintenanceLineKey.value).toBe(maintenanceLineKey);
    },
  );

  it('accepts a SemVer maintenance line key and preserves its branch and tag format', () => {
    const maintenanceLineKey = 'v1.1.0-airgap-a';

    const actualBranchName = createMaintenanceBranchName(maintenanceLineKey);
    const actualTagName = createNextMaintenanceTagName(maintenanceLineKey, []);

    nodeAssert(actualBranchName.isOk);
    nodeAssert(actualTagName.isOk);
    expect(actualBranchName.value).toBe('maintenance/v1.1.0-airgap-a');
    expect(actualTagName.value).toBe('v1.1.0-airgap-a-maintenance.1');
  });

  it.each([
    ['v1.2.2-rc.1', '1.2.2-rc.1', 'prerelease'],
    ['v1.2.2-rc.10', '1.2.2-rc.10', 'prerelease'],
    ['v1.2.2', '1.2.2', 'stable'],
  ] as const)('parses maintenance Git tag %s separately from its application version', (tagName, version, kind) => {
    const actualMaintenanceTag = parseMaintenanceApplicationTagName(tagName);

    nodeAssert(actualMaintenanceTag.isOk);
    expect(actualMaintenanceTag.value.applicationVersion).toBe(version);
    expect(actualMaintenanceTag.value.kind).toBe(kind);
  });

  it.each([
    'v0.9.9',
    'v01.2.2',
    'v1.02.2',
    'v1.2.02',
    'v1.2.2-rc.0',
    'v1.2.2-rc.01',
    'v1.2.2-rc.9007199254740992',
    'v1.2.2-beta.1',
    'v1.2.2-pre.1',
  ])('rejects malformed or unsupported maintenance Git tag %s', invalidTagName => {
    const actualMaintenanceTag = parseMaintenanceApplicationTagName(invalidTagName);

    nodeAssert(actualMaintenanceTag.isErr);
  });

  it.each(['1.2.2', '1.2.2-rc.1'])('creates a maintenance Git tag for application version %s', version => {
    const actualMaintenanceTag = createMaintenanceApplicationTagName(version);

    nodeAssert(actualMaintenanceTag.isOk);
    expect(actualMaintenanceTag.value).toBe(`v${version}`);
  });

  it.each([
    'v1.1-airgap-a',
    'v01.1.0-airgap-a',
    'v1.1.0',
    'v0.9.9-airgap-a',
    'v1.1.0',
    'v1.1.0-Airgap-a',
    'v1.1.0-airgap--a',
    'v1.1.0-airgap-',
    'v1.1.0-air_gap',
    'v1.1.0-airgap/a',
    'v1.1.0-airgap a',
  ])('validateMaintenanceLineKey() rejects malformed maintenance line key "%s"', invalidMaintenanceLineKey => {
    const actualMaintenanceLineKey = validateMaintenanceLineKey(invalidMaintenanceLineKey);

    nodeAssert(actualMaintenanceLineKey.isErr);

    expect(actualMaintenanceLineKey.error.message).toBe(`Invalid maintenance line key: ${invalidMaintenanceLineKey}`);
  });

  it('createMaintenanceBranchName() creates the maintenance branch name', () => {
    const maintenanceLineKey = 'v1.1.0-airgap-a';

    const actualMaintenanceBranchName = createMaintenanceBranchName(maintenanceLineKey);

    nodeAssert(actualMaintenanceBranchName.isOk);

    expect(actualMaintenanceBranchName.value).toBe('maintenance/v1.1.0-airgap-a');
  });

  it('validateMaintenanceBranchName() accepts a generated maintenance branch name', () => {
    const maintenanceBranchName = 'maintenance/v1.1.0-airgap-a';

    const actualMaintenanceBranchName = validateMaintenanceBranchName(maintenanceBranchName);

    nodeAssert(actualMaintenanceBranchName.isOk);

    expect(actualMaintenanceBranchName.value).toBe(maintenanceBranchName);
  });

  it.each(['maintenance/v0.9.9-airgap-a', 'release/1.1.0', 'maintenance/v1.1.0-airgap--a'])(
    'validateMaintenanceBranchName() rejects invalid maintenance branch name "%s"',
    invalidMaintenanceBranchName => {
      const actualMaintenanceBranchName = validateMaintenanceBranchName(invalidMaintenanceBranchName);

      nodeAssert(actualMaintenanceBranchName.isErr);

      expect(actualMaintenanceBranchName.error.message).toBe(
        `Invalid maintenance branch name: ${invalidMaintenanceBranchName}`,
      );
    },
  );

  it.each(['v0.9.9-airgap-a-maintenance.1', 'v1.1.0-airgap-a-maintenance.1', 'v1.2.0-airgap-hotfix-maintenance.10'])(
    'validateMaintenanceTagName() accepts a valid maintenance tag "%s"',
    maintenanceTagName => {
      const actualMaintenanceTagName = validateMaintenanceTagName(maintenanceTagName);

      nodeAssert(actualMaintenanceTagName.isOk);

      expect(actualMaintenanceTagName.value).toBe(maintenanceTagName);
    },
  );

  it.each([
    '2026-07-27.1-airgap-a-maintenance.1',
    'v1.1.0-airgap-a-maintenance.0',
    'v1.1.0-airgap-a-maintenance.x',
    'v1.1.0-Airgap-a-maintenance.1',
    'v1.1.0-airgap--a-maintenance.1',
    'v1.1.0-airgap-a-maintenance-1',
    'v1.1.0-airgap-a-maintenance.1/extra',
  ])('validateMaintenanceTagName() rejects invalid maintenance tag "%s"', invalidMaintenanceTagName => {
    const actualMaintenanceTagName = validateMaintenanceTagName(invalidMaintenanceTagName);

    nodeAssert(actualMaintenanceTagName.isErr);

    expect(actualMaintenanceTagName.error.message).toBe(`Invalid maintenance tag name: ${invalidMaintenanceTagName}`);
  });

  it('createNextMaintenanceTagName() starts at maintenance.1 with an empty history', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('v1.1.0-airgap-a', []);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('v1.1.0-airgap-a-maintenance.1');
  });

  it('createNextMaintenanceTagName() increments maintenance.9 to maintenance.10', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('v1.1.0-airgap-a', [
      'v1.1.0-airgap-a-maintenance.9',
    ]);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('v1.1.0-airgap-a-maintenance.10');
  });

  it('createNextMaintenanceTagName() ignores malformed and different-line maintenance tags', () => {
    const maintenanceLineKey = 'v1.1.0-airgap-a';
    const existingTagNames = [
      'v1.1.0-airgap-ab-maintenance.99',
      'v1.1.0-airgap-a-maintenance.0',
      'v1.1.0-airgap-a-maintenance.01',
      'v1.1.0-airgap-a-maintenance.x',
      'v1.1.0-airgap-a-maintenance.2-extra',
      'v1.1.0-airgap-a-maintenance.2',
    ];

    const actualNextMaintenanceTagName = createNextMaintenanceTagName(maintenanceLineKey, existingTagNames);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('v1.1.0-airgap-a-maintenance.3');
  });

  it('createNextMaintenanceTagName() ignores unrelated tags', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('v1.1.0-airgap-a', [
      'v1.1.0-airgap-b-maintenance.9',
      'v1.1.0-airgap-a-maintenance.2',
      'v1.1.0',
      'unrelated-tag',
    ]);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('v1.1.0-airgap-a-maintenance.3');
  });

  it('validateMaintenanceSource() accepts a matching stable SemVer Production tag', () => {
    const actualSourceProductionTag = validateMaintenanceSource('v1.1.0-airgap-a', 'v1.1.0');

    nodeAssert(actualSourceProductionTag.isOk);

    expect(actualSourceProductionTag.value).toBe('v1.1.0');
  });

  it('validateMaintenanceSource() rejects a stable tag from a different SemVer release', () => {
    const actualSourceProductionTag = validateMaintenanceSource('v1.1.0-airgap-a', 'v1.2.0');

    nodeAssert(actualSourceProductionTag.isErr);

    expect(actualSourceProductionTag.error.message).toBe(
      'Source production tag v1.2.0 does not belong to maintenance line v1.1.0-airgap-a',
    );
  });

  it('validateMaintenanceSource() rejects a Production tag from a different release identifier', () => {
    const actualSourceProductionTag = validateMaintenanceSource('v1.1.0-airgap-a', 'v1.2.0');

    nodeAssert(actualSourceProductionTag.isErr);

    expect(actualSourceProductionTag.error.message).toBe(
      'Source production tag v1.2.0 does not belong to maintenance line v1.1.0-airgap-a',
    );
  });

  it('validateMaintenanceSource() rejects a date-based Production tag', () => {
    const actualSourceProductionTag = validateMaintenanceSource('v1.1.0-airgap-a', '2026-07-27.1-production');

    nodeAssert(actualSourceProductionTag.isErr);
  });

  it.each([
    ['v1.0.0', '1.0.0'],
    ['v1.2.0', '1.2.0'],
  ])(
    'resolveWebappBuildVersion() preserves the version for production tag "%s"',
    (productionTagName, expectedVersion) => {
      const actualBuildVersion = resolveWebappBuildVersion(
        productionTagName,
        '025edc663787b3d2da366f21a5958013201e6cd4',
        'development',
      );

      nodeAssert(actualBuildVersion.isOk === true);

      expect(actualBuildVersion.value).toBe(expectedVersion);
    },
  );

  it.each([
    ['', 'main', 'main-025edc6'],
    ['', 'development', 'dev-025edc6'],
    ['v1.2.0-staging.1', 'development', 'dev-025edc6'],
  ])(
    'resolveWebappBuildVersion() resolves build reference "%s" on the %s channel to "%s"',
    (buildReferenceName, buildChannel, expectedVersion) => {
      const actualBuildVersion = resolveWebappBuildVersion(
        buildReferenceName,
        '025edc663787b3d2da366f21a5958013201e6cd4',
        buildChannel,
      );

      nodeAssert(actualBuildVersion.isOk === true);

      expect(actualBuildVersion.value).toBe(expectedVersion);
    },
  );

  it('resolveWebappBuildVersion() uses the explicit unknown fallback without a commit', () => {
    const actualBuildVersion = resolveWebappBuildVersion('', '', 'development');

    nodeAssert(actualBuildVersion.isOk === true);

    expect(actualBuildVersion.value).toBe('dev-unknown');
  });

  it('resolveWebappBuildVersion() rejects unknown non-empty tags', () => {
    const actualBuildVersion = resolveWebappBuildVersion('v1.0.0-production.unknown', '025edc6', 'development');

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('Invalid production tag name: v1.0.0-production.unknown');
  });

  it('resolveWebappBuildVersion() requires a production tag on the production channel', () => {
    const actualBuildVersion = resolveWebappBuildVersion('', '025edc663787b3d2da366f21a5958013201e6cd4', 'production');

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('A production webapp build requires a production tag name');
  });

  it('resolveWebappBuildVersion() rejects a non-production tag on the production channel', () => {
    const actualBuildVersion = resolveWebappBuildVersion(
      'v1.0.0-beta.1',
      '025edc663787b3d2da366f21a5958013201e6cd4',
      'production',
    );

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('Invalid production tag name: v1.0.0-beta.1');
  });
});
