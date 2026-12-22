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

import {isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {Result} from 'true-myth';
import type {NonEmptyString} from 'type-fest';
import {z} from 'zod';

import {parseMaintenanceApplicationTagName} from './releaseMetadata.ts';
import type {MaintenanceApplicationTagName, MaintenanceLineKey} from './releaseMetadata.ts';
import {isPreOneWebAppVersion, parseStableWebAppTagName} from './webappReleaseIdentity.ts';
import type {StableWebAppTagName} from './webappReleaseIdentity.ts';
import type {WebAppVersion} from './webappVersion.ts';

import {
  resolveExpectedMaintenanceDistributionIdentity,
  validateMaintenanceDistributionArtifactName,
} from '../maintenanceRelease/maintenanceRelease.ts';

export type WebAppReleaseTagInput = {
  readonly tagName: string;
  readonly tagObjectSha: string;
  readonly commitSha: string;
  readonly annotation: string;
};

export type ProductionWebAppReleaseIdentity = {
  readonly kind: 'production';
  readonly tagName: StableWebAppTagName;
  readonly tagObjectSha: string;
  readonly version: WebAppVersion;
  readonly commitSha: string;
  readonly historical: boolean;
};

export type MaintenanceWebAppReleaseIdentity = {
  readonly kind: 'maintenance';
  readonly tagName: MaintenanceApplicationTagName;
  readonly tagObjectSha: string;
  readonly applicationVersion: string;
  readonly stableVersion: WebAppVersion;
  readonly maintenanceLineKey: MaintenanceLineKey;
  readonly releaseTrack: NonEmptyString<`release/${string}`>;
  readonly sourceProductionTag: StableWebAppTagName;
  readonly commitSha: string;
  readonly sourceWorkflowRunId: string;
  readonly distributionArtifactName: string;
  readonly distributionArchiveChecksum: string;
  readonly ebsArtifactChecksum: string;
};

export type WebAppReleaseIdentity = ProductionWebAppReleaseIdentity | MaintenanceWebAppReleaseIdentity;

const historicalProductionTagNames = [
  'v1.0.0',
  'v1.1.0',
  'v1.2.0',
  'v1.2.1',
  'v1.3.0',
  'v1.4.0',
  'v1.5.0',
  'v1.6.0',
] as const;

const historicalProductionAnnotationByTagName = new Map<string, string>([
  ['v1.0.0', 'Bootstrap WebApp SemVer v1.0.0 from 2026-10-06.1-production'],
  ...historicalProductionTagNames.slice(1).map(tagName => {
    return [tagName, `Release ${tagName}`] as const;
  }),
]);

const productionAnnotation = z.strictObject({
  Release: z.string(),
  'Release kind': z.literal('production'),
});

const checksum = z.string().regex(/^[0-9a-f]{64}$/u);
const maintenanceAnnotation = z.strictObject({
  Release: z.string(),
  'Release kind': z.literal('maintenance'),
  'Release track': z.string(),
  'Application version': z.string(),
  'Maintenance line key': z.string(),
  'Source Production tag': z.string(),
  'Maintenance commit': z.string(),
  'Maintenance validation': z.literal('passed'),
  'Source workflow run ID': z.string().regex(/^[1-9]\d*$/u),
  'Distribution artifact': z.string(),
  'Distribution archive SHA-256': checksum,
  'EBS artifact SHA-256': checksum,
  'Workflow run URL': z.string().min(1),
  'Dispatch reason': z.string().trim().min(1),
});
const releaseAnnotation = z.discriminatedUnion('Release kind', [productionAnnotation, maintenanceAnnotation]);

function parseAnnotation(annotation: string): Result<z.infer<typeof releaseAnnotation>, Error> {
  const fields = new Map<string, string>();
  for (const line of annotation.split(/\r?\n/u)) {
    if (!isNonEmptyString(line)) {
      continue;
    }

    const match = /^(?<name>[^:]+): (?<value>.+)$/u.exec(line);
    const name = match?.groups?.name;
    const value = match?.groups?.value;
    if (isUndefined(name) || isUndefined(value) || fields.has(name)) {
      return Result.err(new Error('Malformed or duplicate release annotation field'));
    }

    fields.set(name, value);
  }

  const parsed = releaseAnnotation.safeParse(Object.fromEntries(fields));

  return parsed.success ? Result.ok(parsed.data) : Result.err(new Error('Invalid release annotation'));
}

function maintenanceIdentity(
  options: WebAppReleaseTagInput,
  fields: z.infer<typeof maintenanceAnnotation>,
): Result<MaintenanceWebAppReleaseIdentity, Error> {
  const {tagName, tagObjectSha, commitSha} = options;
  const tag = parseMaintenanceApplicationTagName(tagName);
  if (tag.isErr) {
    return Result.err(tag.error);
  }

  const sourceProductionTag = fields['Source Production tag'];
  const releaseTrack = fields['Release track'];
  const identity = resolveExpectedMaintenanceDistributionIdentity({
    maintenanceTag: tagName,
    maintenanceLineKey: fields['Maintenance line key'],
    applicationVersion: fields['Application version'],
    sourceProductionTag,
    releaseTrack,
  });
  if (identity.isErr) {
    return Result.err(identity.error);
  }

  const artifact = validateMaintenanceDistributionArtifactName(fields['Distribution artifact'], tagName);
  if (artifact.isErr) {
    return Result.err(artifact.error);
  }

  const sourceWorkflowRunId = fields['Source workflow run ID'];
  const consistentEvidence =
    fields['Maintenance commit'] === commitSha &&
    identity.value.maintenanceLineKey === `${sourceProductionTag}-track` &&
    fields['Workflow run URL'].endsWith(`/actions/runs/${sourceWorkflowRunId}`);
  if (!consistentEvidence) {
    return Result.err(new Error(`Inconsistent release line evidence for ${tagName}`));
  }

  return Result.ok({
    kind: 'maintenance',
    tagName: tag.value.tagName,
    tagObjectSha,
    applicationVersion: tag.value.applicationVersion,
    stableVersion: tag.value.stableVersion,
    maintenanceLineKey: identity.value.maintenanceLineKey,
    releaseTrack: releaseTrack as MaintenanceWebAppReleaseIdentity['releaseTrack'],
    sourceProductionTag: sourceProductionTag as StableWebAppTagName,
    commitSha,
    sourceWorkflowRunId,
    distributionArtifactName: artifact.value,
    distributionArchiveChecksum: fields['Distribution archive SHA-256'],
    ebsArtifactChecksum: fields['EBS artifact SHA-256'],
  });
}

export function classifyWebAppReleaseTag(options: WebAppReleaseTagInput): Result<WebAppReleaseIdentity, Error> {
  const {tagName, tagObjectSha, commitSha, annotation} = options;
  const validObjectIds = [tagObjectSha, commitSha].every(objectId => {
    return /^[0-9a-f]{40}$/u.test(objectId);
  });
  if (!validObjectIds) {
    return Result.err(new Error(`Invalid object identity for ${tagName}`));
  }

  const historical = historicalProductionAnnotationByTagName.get(tagName) === annotation.trim();
  if (!historical) {
    const parsed = parseAnnotation(annotation);
    if (parsed.isErr || parsed.value.Release !== tagName) {
      return Result.err(new Error(`Missing or inconsistent release annotation on ${tagName}`));
    }

    if (parsed.value['Release kind'] === 'maintenance') {
      return maintenanceIdentity(options, parsed.value);
    }
  }

  const version = parseStableWebAppTagName(tagName);
  if (version.isErr) {
    return Result.err(version.error);
  }

  if (isPreOneWebAppVersion(version.value)) {
    return Result.err(new Error(`WebApp Production releases must be v1.0.0 or later: ${tagName}`));
  }

  return Result.ok({
    kind: 'production',
    tagName: tagName as StableWebAppTagName,
    tagObjectSha,
    version: version.value,
    commitSha,
    historical,
  });
}

export function isStableProductionReleaseIdentity(
  releaseIdentity: WebAppReleaseIdentity,
): releaseIdentity is ProductionWebAppReleaseIdentity {
  return releaseIdentity.kind === 'production';
}
