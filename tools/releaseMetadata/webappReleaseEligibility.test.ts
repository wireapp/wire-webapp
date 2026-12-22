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

import {classifyWebAppReleaseTag} from './webappReleaseEligibility.ts';
import {describe, expect, it} from 'vitest';

const tagObjectSha = 'a'.repeat(40);
const releaseCommitSha = 'b'.repeat(40);
const archiveChecksum = 'c'.repeat(64);
const ebsChecksum = 'd'.repeat(64);

function createMaintenanceAnnotation(options: {
  readonly tagName: string;
  readonly applicationVersion: string;
  readonly maintenanceCommitSha?: string;
  readonly maintenanceLineKey?: string;
  readonly releaseTrack?: string;
  readonly sourceProductionTag?: string;
}): string {
  return [
    `Release: ${options.tagName}`,
    'Release kind: maintenance',
    `Release track: ${options.releaseTrack ?? 'release/1.2'}`,
    `Application version: ${options.applicationVersion}`,
    `Maintenance line key: ${options.maintenanceLineKey ?? 'v1.2.1-track'}`,
    `Source Production tag: ${options.sourceProductionTag ?? 'v1.2.1'}`,
    `Maintenance commit: ${options.maintenanceCommitSha ?? releaseCommitSha}`,
    'Maintenance validation: passed',
    'Source workflow run ID: 123456',
    `Distribution artifact: maintenance-distribution-${options.tagName}-1`,
    `Distribution archive SHA-256: ${archiveChecksum}`,
    `EBS artifact SHA-256: ${ebsChecksum}`,
    'Workflow run URL: https://github.com/wireapp/wire-webapp/actions/runs/123456',
    'Dispatch reason: AVS security update',
  ].join('\n');
}

describe('WebApp release tag eligibility', () => {
  it.each(['v1.0.0', 'v1.1.0', 'v1.2.0', 'v1.2.1', 'v1.3.0', 'v1.4.0', 'v1.5.0', 'v1.6.0'])(
    'accepts known historical Production release %s',
    tagName => {
      const annotation =
        tagName === 'v1.0.0' ? 'Bootstrap WebApp SemVer v1.0.0 from 2026-10-06.1-production' : `Release ${tagName}`;
      const actualIdentityResult = classifyWebAppReleaseTag({
        tagName,
        tagObjectSha,
        commitSha: releaseCommitSha,
        annotation,
      });

      nodeAssert(actualIdentityResult.isOk);
      expect(actualIdentityResult.value).toMatchObject({kind: 'production', tagName, historical: true});
    },
  );

  it('accepts a new explicitly classified Production release', () => {
    const actualIdentityResult = classifyWebAppReleaseTag({
      tagName: 'v1.7.0',
      tagObjectSha,
      commitSha: releaseCommitSha,
      annotation: 'Release: v1.7.0\nRelease kind: production',
    });

    nodeAssert(actualIdentityResult.isOk);
    expect(actualIdentityResult.value).toMatchObject({kind: 'production', tagName: 'v1.7.0', version: '1.7.0'});
  });

  it.each([
    ['v1.2.2', '1.2.2', 'stable'],
    ['v1.2.2-rc.3', '1.2.2-rc.3', 'prerelease'],
  ])('parses maintenance tag %s independently from the application version', (tagName, applicationVersion) => {
    const actualIdentityResult = classifyWebAppReleaseTag({
      tagName,
      tagObjectSha,
      commitSha: releaseCommitSha,
      annotation: createMaintenanceAnnotation({tagName, applicationVersion}),
    });

    nodeAssert(actualIdentityResult.isOk);
    expect(actualIdentityResult.value).toMatchObject({
      kind: 'maintenance',
      tagName,
      applicationVersion,
      stableVersion: '1.2.2',
      releaseTrack: 'release/1.2',
      maintenanceLineKey: 'v1.2.1-track',
      sourceProductionTag: 'v1.2.1',
      commitSha: releaseCommitSha,
    });
  });

  it.each([
    {tagName: 'v0.9.9', annotation: 'Release: v0.9.9\nRelease kind: production'},
    {tagName: 'v1.7.0', annotation: 'Release v1.7.0'},
    {tagName: 'v1.7.0', annotation: 'Release: v1.7.0\nRelease kind: unknown'},
    {tagName: 'v1.7.0', annotation: 'Release: v1.7.0\nRelease kind: production\nRelease kind: maintenance'},
    {tagName: 'v1.2.2-rc.1', annotation: 'Release: v1.2.2-rc.1\nRelease kind: production'},
  ])('rejects unknown, contradictory, or malformed release metadata', options => {
    const actualIdentityResult = classifyWebAppReleaseTag({
      tagName: options.tagName,
      tagObjectSha,
      commitSha: releaseCommitSha,
      annotation: options.annotation,
    });

    expect(actualIdentityResult.isErr).toBe(true);
  });

  it.each([
    {maintenanceCommitSha: 'e'.repeat(40)},
    {maintenanceLineKey: 'v1.2.1-another-track'},
    {releaseTrack: 'release/1.3'},
    {sourceProductionTag: 'v1.3.0'},
  ])('rejects inconsistent maintenance artifact identity', inconsistentIdentity => {
    const tagName = 'v1.2.2';
    const actualIdentityResult = classifyWebAppReleaseTag({
      tagName,
      tagObjectSha,
      commitSha: releaseCommitSha,
      annotation: createMaintenanceAnnotation({
        tagName,
        applicationVersion: '1.2.2',
        ...inconsistentIdentity,
      }),
    });

    expect(actualIdentityResult.isErr).toBe(true);
  });

  it('rejects malformed commit identities and artifact checksums', () => {
    const tagName = 'v1.2.2';
    const malformedAnnotation = createMaintenanceAnnotation({tagName, applicationVersion: '1.2.2'}).replace(
      archiveChecksum,
      'not-a-checksum',
    );
    const actualIdentityResult = classifyWebAppReleaseTag({
      tagName,
      tagObjectSha,
      commitSha: 'not-a-commit',
      annotation: malformedAnnotation,
    });

    expect(actualIdentityResult.isErr).toBe(true);
  });
});
