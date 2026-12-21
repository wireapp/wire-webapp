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

import {isNonEmptyArray, isNull, isSafeInteger, isUndefined} from '@sindresorhus/is';
import {Result} from 'true-myth';
import type {NonEmptyString} from 'type-fest';

import {parseStableWebAppTagName} from './webappReleaseIdentity.ts';
import type {StableWebAppTagName} from './webappReleaseIdentity.ts';
import {validateWebAppVersion} from './webappVersion.ts';
import type {WebAppVersion} from './webappVersion.ts';

type NonZeroDecimalDigit = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

// Retained for maintenance lines and immutable historical Production tags.
export type ReleaseIdentifier =
  NonEmptyString<`${number}${number}${number}${number}-${number}${number}-${number}${number}.${NonZeroDecimalDigit}${string}`>;
export type ProductionTagName = NonEmptyString<`${ReleaseIdentifier}-production`>;
export type MaintenanceReleaseIdentifier = ReleaseIdentifier | StableWebAppTagName;
export type MaintenanceSourceProductionTagName = ProductionTagName | StableWebAppTagName;
export type MaintenanceLineKey = NonEmptyString<`${MaintenanceReleaseIdentifier}-${string}`>;
export type MaintenanceBranchName = NonEmptyString<`maintenance/${MaintenanceLineKey}`>;
export type MaintenanceTagName = NonEmptyString<`${MaintenanceLineKey}-maintenance.${number}`>;
export type MaintenanceApplicationTagName = NonEmptyString<`v${string}`>;
export type ParsedMaintenanceApplicationTag =
  | {
      readonly kind: 'stable';
      readonly tagName: MaintenanceApplicationTagName;
      readonly applicationVersion: WebAppVersion;
      readonly stableVersion: WebAppVersion;
    }
  | {
      readonly kind: 'prerelease';
      readonly tagName: MaintenanceApplicationTagName;
      readonly applicationVersion: string;
      readonly stableVersion: WebAppVersion;
      readonly prereleaseNumber: number;
    };
export type WebappBuildChannel = 'main' | 'development' | 'production';

const releaseDatePattern = String.raw`\d{4}-\d{2}-\d{2}`;
const releaseIdentifierPattern = String.raw`${releaseDatePattern}\.[1-9]\d*`;
const stableWebAppReleaseIdentifierPattern = String.raw`v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)`;
const maintenanceReleaseIdentifierPattern = String.raw`(?:${releaseIdentifierPattern}|${stableWebAppReleaseIdentifierPattern})`;
const productionTagNamePattern = new RegExp(`^(${releaseIdentifierPattern})-production$`);
const maintenanceLineKeyPattern = new RegExp(
  String.raw`^${maintenanceReleaseIdentifierPattern}-[a-z0-9]+(?:-[a-z0-9]+)*$`,
);
const maintenanceBranchNamePattern = new RegExp(
  String.raw`^maintenance/${maintenanceReleaseIdentifierPattern}-[a-z0-9]+(?:-[a-z0-9]+)*$`,
);
const maintenanceTagNamePattern = new RegExp(
  String.raw`^${maintenanceReleaseIdentifierPattern}-[a-z0-9]+(?:-[a-z0-9]+)*-maintenance\.[1-9]\d*$`,
);
const maintenanceTagNumberPattern = /^[1-9]\d*$/;
const maintenanceApplicationTagNamePattern =
  /^v(?<major>[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-rc\.(?<prereleaseNumber>[1-9]\d*))?$/u;

function isMaintenanceLineKey(value: string): value is MaintenanceLineKey {
  const matchesMaintenanceLineKeyPattern = maintenanceLineKeyPattern.test(value);

  return matchesMaintenanceLineKeyPattern;
}

function isMaintenanceBranchName(value: string): value is MaintenanceBranchName {
  const matchesMaintenanceBranchNamePattern = maintenanceBranchNamePattern.test(value);

  return matchesMaintenanceBranchNamePattern;
}

function isMaintenanceTagName(value: string): value is MaintenanceTagName {
  const matchesMaintenanceTagNamePattern = maintenanceTagNamePattern.test(value);

  return matchesMaintenanceTagNamePattern;
}

export function validateProductionTagName(productionTagName: string): Result<ProductionTagName, Error> {
  const productionTagNameMatchesPattern = productionTagNamePattern.test(productionTagName);

  if (!productionTagNameMatchesPattern) {
    return Result.err(new Error(`Invalid production tag name: ${productionTagName}`));
  }

  return Result.ok(productionTagName as ProductionTagName);
}

export function validateMaintenanceLineKey(maintenanceLineKey: string): Result<MaintenanceLineKey, Error> {
  if (!isMaintenanceLineKey(maintenanceLineKey)) {
    return Result.err(new Error(`Invalid maintenance line key: ${maintenanceLineKey}`));
  }

  return Result.ok(maintenanceLineKey);
}

export function createMaintenanceBranchName(maintenanceLineKey: string): Result<MaintenanceBranchName, Error> {
  const maintenanceLineKeyResult = validateMaintenanceLineKey(maintenanceLineKey);

  if (maintenanceLineKeyResult.isErr) {
    return Result.err(maintenanceLineKeyResult.error);
  }

  return validateMaintenanceBranchName(`maintenance/${maintenanceLineKeyResult.value}`);
}

export function validateMaintenanceBranchName(maintenanceBranchName: string): Result<MaintenanceBranchName, Error> {
  if (!isMaintenanceBranchName(maintenanceBranchName)) {
    return Result.err(new Error(`Invalid maintenance branch name: ${maintenanceBranchName}`));
  }

  return Result.ok(maintenanceBranchName);
}

export function validateMaintenanceTagName(maintenanceTagName: string): Result<MaintenanceTagName, Error> {
  if (!isMaintenanceTagName(maintenanceTagName)) {
    return Result.err(new Error(`Invalid maintenance tag name: ${maintenanceTagName}`));
  }

  return Result.ok(maintenanceTagName);
}

export function parseMaintenanceApplicationTagName(
  maintenanceTagName: string,
): Result<ParsedMaintenanceApplicationTag, Error> {
  const tagNameMatch = maintenanceApplicationTagNamePattern.exec(maintenanceTagName);

  if (isNull(tagNameMatch)) {
    return Result.err(new Error(`Invalid SemVer maintenance tag name: ${maintenanceTagName}`));
  }

  const majorVersion = tagNameMatch.groups?.major;
  const minorVersion = tagNameMatch.groups?.minor;
  const patchVersion = tagNameMatch.groups?.patch;
  const prereleaseNumberText = tagNameMatch.groups?.prereleaseNumber;

  if (isUndefined(majorVersion) || isUndefined(minorVersion) || isUndefined(patchVersion)) {
    return Result.err(new Error(`Invalid SemVer maintenance tag name: ${maintenanceTagName}`));
  }

  const stableVersion = `${majorVersion}.${minorVersion}.${patchVersion}`;
  const tagName = maintenanceTagName as MaintenanceApplicationTagName;
  const stableVersionResult = validateWebAppVersion(stableVersion);

  if (stableVersionResult.isErr) {
    return Result.err(stableVersionResult.error);
  }

  if (isUndefined(prereleaseNumberText)) {
    return Result.ok({
      kind: 'stable',
      tagName,
      applicationVersion: stableVersionResult.value,
      stableVersion: stableVersionResult.value,
    });
  }

  const prereleaseNumber = Number(prereleaseNumberText);

  if (!isSafeInteger(prereleaseNumber)) {
    return Result.err(new Error(`Invalid SemVer maintenance tag name: ${maintenanceTagName}`));
  }

  const applicationVersion = `${stableVersion}-rc.${prereleaseNumberText}`;

  return Result.ok({
    kind: 'prerelease',
    tagName,
    applicationVersion,
    stableVersion: stableVersionResult.value,
    prereleaseNumber,
  });
}

export function createMaintenanceApplicationTagName(
  applicationVersion: string,
): Result<MaintenanceApplicationTagName, Error> {
  const tagName = `v${applicationVersion}`;
  const parsedMaintenanceTagResult = parseMaintenanceApplicationTagName(tagName);

  if (parsedMaintenanceTagResult.isErr) {
    return Result.err(parsedMaintenanceTagResult.error);
  }

  return Result.ok(parsedMaintenanceTagResult.value.tagName);
}

export function validateMaintenanceApplicationVersion(applicationVersion: string): Result<string, Error> {
  const maintenanceTagResult = createMaintenanceApplicationTagName(applicationVersion);

  if (maintenanceTagResult.isErr) {
    return Result.err(new Error(`Invalid maintenance application version: ${applicationVersion}`));
  }

  return Result.ok(applicationVersion);
}

export function createNextMaintenanceTagName(
  maintenanceLineKey: string,
  existingTagNames: readonly string[],
): Result<MaintenanceTagName, Error> {
  const maintenanceLineKeyResult = validateMaintenanceLineKey(maintenanceLineKey);

  if (maintenanceLineKeyResult.isErr) {
    return Result.err(maintenanceLineKeyResult.error);
  }

  const maintenanceTagPrefix = `${maintenanceLineKeyResult.value}-maintenance.`;
  const existingMaintenanceTagNumbers = existingTagNames.flatMap(existingTagName => {
    if (!existingTagName.startsWith(maintenanceTagPrefix)) {
      return [];
    }

    const maintenanceTagNumberText = existingTagName.slice(maintenanceTagPrefix.length);
    const maintenanceTagNumberIsValid = maintenanceTagNumberPattern.test(maintenanceTagNumberText);

    if (!maintenanceTagNumberIsValid) {
      return [];
    }

    return [Number(maintenanceTagNumberText)];
  });
  const latestMaintenanceTagNumber = isNonEmptyArray(existingMaintenanceTagNumbers)
    ? Math.max(...existingMaintenanceTagNumbers)
    : 0;
  const nextMaintenanceTagNumber = latestMaintenanceTagNumber + 1;

  return validateMaintenanceTagName(`${maintenanceLineKeyResult.value}-maintenance.${nextMaintenanceTagNumber}`);
}

export function validateMaintenanceSource(
  maintenanceLineKey: string,
  sourceProductionTag: string,
): Result<MaintenanceSourceProductionTagName, Error> {
  const maintenanceLineKeyResult = validateMaintenanceLineKey(maintenanceLineKey);

  if (maintenanceLineKeyResult.isErr) {
    return Result.err(maintenanceLineKeyResult.error);
  }

  const sourceProductionTagResult = sourceProductionTag.startsWith('v')
    ? parseStableWebAppTagName(sourceProductionTag).map(() => {
        return sourceProductionTag as StableWebAppTagName;
      })
    : validateProductionTagName(sourceProductionTag);

  if (sourceProductionTagResult.isErr) {
    return Result.err(sourceProductionTagResult.error);
  }

  const expectedMaintenanceReleaseIdentifier = sourceProductionTagResult.value.endsWith('-production')
    ? sourceProductionTagResult.value.slice(0, -'-production'.length)
    : sourceProductionTagResult.value;

  if (!maintenanceLineKeyResult.value.startsWith(`${expectedMaintenanceReleaseIdentifier}-`)) {
    return Result.err(
      new Error(
        `Source production tag ${sourceProductionTag} does not belong to maintenance line ${maintenanceLineKey}`,
      ),
    );
  }

  return Result.ok(sourceProductionTagResult.value);
}
