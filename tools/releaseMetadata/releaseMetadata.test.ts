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
  validateProductionTagName,
} from './releaseMetadata.ts';
import {resolveWebappBuildVersion} from './webappProductionRelease.ts';
import {describe, expect, it} from 'vitest';

describe('releaseMetadata', () => {
  it('validateProductionTagName() accepts a production tag name', () => {
    const productionTagName = '2026-06-19.1-production';

    const actualProductionTagName = validateProductionTagName(productionTagName);

    nodeAssert(actualProductionTagName.isOk === true);

    expect(actualProductionTagName.value).toBe(productionTagName);
  });

  it.each(['2026-07-27.1-airgap-a', '2026-07-27.1-airgap-hotfix'])(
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
    '2026-07-27.0-airgap-a',
    '2026-07-27-airgap-a',
    '2026-7-27.1-airgap-a',
    '2026-07-27.1',
    '2026-07-27.1-Airgap-a',
    '2026-07-27.1-airgap--a',
    '2026-07-27.1-airgap-',
    '2026-07-27.1-air_gap',
    '2026-07-27.1-airgap/a',
    '2026-07-27.1-airgap a',
  ])('validateMaintenanceLineKey() rejects malformed maintenance line key "%s"', invalidMaintenanceLineKey => {
    const actualMaintenanceLineKey = validateMaintenanceLineKey(invalidMaintenanceLineKey);

    nodeAssert(actualMaintenanceLineKey.isErr);

    expect(actualMaintenanceLineKey.error.message).toBe(`Invalid maintenance line key: ${invalidMaintenanceLineKey}`);
  });

  it('createMaintenanceBranchName() creates the maintenance branch name', () => {
    const maintenanceLineKey = '2026-07-27.1-airgap-a';

    const actualMaintenanceBranchName = createMaintenanceBranchName(maintenanceLineKey);

    nodeAssert(actualMaintenanceBranchName.isOk);

    expect(actualMaintenanceBranchName.value).toBe('maintenance/2026-07-27.1-airgap-a');
  });

  it('validateMaintenanceBranchName() accepts a generated maintenance branch name', () => {
    const maintenanceBranchName = 'maintenance/2026-07-27.1-airgap-a';

    const actualMaintenanceBranchName = validateMaintenanceBranchName(maintenanceBranchName);

    nodeAssert(actualMaintenanceBranchName.isOk);

    expect(actualMaintenanceBranchName.value).toBe(maintenanceBranchName);
  });

  it.each(['maintenance/2026-07-27.0-airgap-a', 'release/1.1.0', 'maintenance/2026-07-27.1-airgap--a'])(
    'validateMaintenanceBranchName() rejects invalid maintenance branch name "%s"',
    invalidMaintenanceBranchName => {
      const actualMaintenanceBranchName = validateMaintenanceBranchName(invalidMaintenanceBranchName);

      nodeAssert(actualMaintenanceBranchName.isErr);

      expect(actualMaintenanceBranchName.error.message).toBe(
        `Invalid maintenance branch name: ${invalidMaintenanceBranchName}`,
      );
    },
  );

  it.each(['2026-07-27.1-airgap-a-maintenance.1', '2026-07-27.1-airgap-a-hotfix-maintenance.10'])(
    'validateMaintenanceTagName() accepts a valid maintenance tag "%s"',
    maintenanceTagName => {
      const actualMaintenanceTagName = validateMaintenanceTagName(maintenanceTagName);

      nodeAssert(actualMaintenanceTagName.isOk);

      expect(actualMaintenanceTagName.value).toBe(maintenanceTagName);
    },
  );

  it.each([
    '2026-07-27.0-airgap-a-maintenance.1',
    '2026-07-27.1-airgap-a-maintenance.0',
    '2026-07-27.1-airgap-a-maintenance.x',
    '2026-07-27.1-Airgap-a-maintenance.1',
    '2026-07-27.1-airgap--a-maintenance.1',
    '2026-07-27.1-airgap-a-maintenance-1',
    '2026-07-27.1-airgap-a-maintenance.1/extra',
  ])('validateMaintenanceTagName() rejects invalid maintenance tag "%s"', invalidMaintenanceTagName => {
    const actualMaintenanceTagName = validateMaintenanceTagName(invalidMaintenanceTagName);

    nodeAssert(actualMaintenanceTagName.isErr);

    expect(actualMaintenanceTagName.error.message).toBe(`Invalid maintenance tag name: ${invalidMaintenanceTagName}`);
  });

  it('createNextMaintenanceTagName() starts at maintenance.1 with an empty history', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('2026-07-27.1-airgap-a', []);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('2026-07-27.1-airgap-a-maintenance.1');
  });

  it('createNextMaintenanceTagName() increments maintenance.9 to maintenance.10', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('2026-07-27.1-airgap-a', [
      '2026-07-27.1-airgap-a-maintenance.9',
    ]);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('2026-07-27.1-airgap-a-maintenance.10');
  });

  it('createNextMaintenanceTagName() ignores malformed and different-line maintenance tags', () => {
    const maintenanceLineKey = '2026-07-27.1-airgap-a';
    const existingTagNames = [
      '2026-07-27.1-airgap-ab-maintenance.99',
      '2026-07-27.1-airgap-a-maintenance.0',
      '2026-07-27.1-airgap-a-maintenance.01',
      '2026-07-27.1-airgap-a-maintenance.x',
      '2026-07-27.1-airgap-a-maintenance.2-extra',
      '2026-07-27.1-airgap-a-maintenance.2',
    ];

    const actualNextMaintenanceTagName = createNextMaintenanceTagName(maintenanceLineKey, existingTagNames);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('2026-07-27.1-airgap-a-maintenance.3');
  });

  it('createNextMaintenanceTagName() ignores unrelated tags', () => {
    const actualNextMaintenanceTagName = createNextMaintenanceTagName('2026-07-27.1-airgap-a', [
      '2026-07-27.1-airgap-b-maintenance.9',
      '2026-07-27.1-airgap-a-maintenance.2',
      '2026-07-27.1-production',
      'unrelated-tag',
    ]);

    nodeAssert(actualNextMaintenanceTagName.isOk);

    expect(actualNextMaintenanceTagName.value).toBe('2026-07-27.1-airgap-a-maintenance.3');
  });

  it('validateMaintenanceSource() accepts a matching Production tag', () => {
    const actualSourceProductionTag = validateMaintenanceSource('2026-07-27.1-airgap-a', '2026-07-27.1-production');

    nodeAssert(actualSourceProductionTag.isOk);

    expect(actualSourceProductionTag.value).toBe('2026-07-27.1-production');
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
    const actualSourceProductionTag = validateMaintenanceSource('2026-07-27.1-airgap-a', '2026-07-28.1-production');

    nodeAssert(actualSourceProductionTag.isErr);

    expect(actualSourceProductionTag.error.message).toBe(
      'Source production tag 2026-07-28.1-production does not belong to maintenance line 2026-07-27.1-airgap-a',
    );
  });

  it('validateMaintenanceSource() rejects a legacy Production tag', () => {
    const actualSourceProductionTag = validateMaintenanceSource('2026-07-27.1-airgap-a', '2026-07-27-production.1');

    nodeAssert(actualSourceProductionTag.isErr);

    expect(actualSourceProductionTag.error.message).toBe('Invalid production tag name: 2026-07-27-production.1');
  });

  it.each(['2026-06-19.0-production', '2026-06-19-production.1', '2026-06-19.1-beta.1', 'release/1.1.0'])(
    'validateProductionTagName() rejects invalid production tag name "%s"',
    invalidProductionTagName => {
      const actualProductionTagName = validateProductionTagName(invalidProductionTagName);

      nodeAssert(actualProductionTagName.isErr === true);

      expect(actualProductionTagName.error.message).toBe(`Invalid production tag name: ${invalidProductionTagName}`);
    },
  );

  it.each([
    ['2026-06-19.1-production', '2026-06-19.1'],
    ['2026-10-06.1-production', '2026-10-06.1'],
    ['2026-06-19-production.1', '2026-06-19-production.1'],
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
    ['2026-07-20-staging.1', 'development', 'dev-025edc6'],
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
    const actualBuildVersion = resolveWebappBuildVersion('2026-06-19.1-production.unknown', '025edc6', 'development');

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('Invalid production tag name: 2026-06-19.1-production.unknown');
  });

  it('resolveWebappBuildVersion() requires a production tag on the production channel', () => {
    const actualBuildVersion = resolveWebappBuildVersion('', '025edc663787b3d2da366f21a5958013201e6cd4', 'production');

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('A production webapp build requires a production tag name');
  });

  it('resolveWebappBuildVersion() rejects a non-production tag on the production channel', () => {
    const actualBuildVersion = resolveWebappBuildVersion(
      '2026-07-20-staging.1',
      '025edc663787b3d2da366f21a5958013201e6cd4',
      'production',
    );

    nodeAssert(actualBuildVersion.isErr === true);

    expect(actualBuildVersion.error.message).toBe('Invalid production tag name: 2026-07-20-staging.1');
  });
});
