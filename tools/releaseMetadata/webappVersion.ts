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

import {isNonEmptyArray, isNull, isString} from '@sindresorhus/is';
import semver from 'semver';
import {Result} from 'true-myth';

declare const webAppVersionBrand: unique symbol;

export type WebAppVersion = string & {readonly [webAppVersionBrand]: 'WebAppVersion'};

export type WebAppVersionBump = 'major' | 'minor' | 'patch';

export type WebAppVersionComparison = -1 | 0 | 1;

function isInvalidStableWebAppVersion(version: string): boolean {
  const parsedVersion = semver.parse(version, {loose: false});

  return (
    isNull(parsedVersion) ||
    isNonEmptyArray(parsedVersion.prerelease) ||
    isNonEmptyArray(parsedVersion.build) ||
    version.startsWith('v') ||
    parsedVersion.version !== version
  );
}

export function validateWebAppVersion(version: unknown): Result<WebAppVersion, Error> {
  if (!isString(version)) {
    return Result.err(new Error('WebApp version must be a string'));
  }

  if (isInvalidStableWebAppVersion(version)) {
    return Result.err(new Error(`Invalid WebApp version: ${version}`));
  }

  return Result.ok(version as WebAppVersion);
}

export function incrementWebAppVersion(currentVersion: string, bump: WebAppVersionBump): Result<WebAppVersion, Error> {
  const currentVersionResult = validateWebAppVersion(currentVersion);

  if (currentVersionResult.isErr) {
    return Result.err(currentVersionResult.error);
  }

  const incrementedVersion = semver.inc(currentVersionResult.value, bump);

  if (isNull(incrementedVersion)) {
    return Result.err(new Error(`Unable to increment WebApp version: ${currentVersion}`));
  }

  return validateWebAppVersion(incrementedVersion);
}

export function compareWebAppVersions(
  leftVersion: string,
  rightVersion: string,
): Result<WebAppVersionComparison, Error> {
  const leftVersionResult = validateWebAppVersion(leftVersion);

  if (leftVersionResult.isErr) {
    return Result.err(leftVersionResult.error);
  }

  const rightVersionResult = validateWebAppVersion(rightVersion);

  if (rightVersionResult.isErr) {
    return Result.err(rightVersionResult.error);
  }

  return Result.ok(semver.compare(leftVersionResult.value, rightVersionResult.value));
}
