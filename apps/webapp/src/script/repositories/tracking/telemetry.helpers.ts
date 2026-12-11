/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {isNonEmptyString} from '@sindresorhus/is';

import {Config} from '../../config';
import type {Logger} from '../../logger/logger';
import {getWebEnvironment} from '../../util/environment';
import {getLogger} from '../../util/logger';

const logger: Logger = getLogger('TelemetryHelpers');

// This variable is used to force the activation of error reporting on specific environments
let forceActivateErrorReporting: boolean = false;

// This method is used by QA to disable the forced activation for testing purposes
export const disableForcedErrorReporting = (): void => {
  forceActivateErrorReporting = false;
};
export const getForcedErrorReportingStatus = (): boolean => {
  return forceActivateErrorReporting;
};

// Init the forced activation of error reporting based on the environment
export const initForcedErrorReporting = (): void => {
  const {COUNTLY_ENABLE_LOGGING, COUNTLY_FORCE_REPORTING} = Config.getConfig();
  const {name} = getWebEnvironment();

  if (COUNTLY_FORCE_REPORTING) {
    forceActivateErrorReporting = true;
    logger.warn(
      `Error reporting is forced to be activated on this environment: ${name}. Countly logging is ${COUNTLY_ENABLE_LOGGING ? 'enabled' : 'disabled'}`,
    );
  }
};

export function isTelemetryEnabledAtCurrentEnvironment(): boolean {
  if (forceActivateErrorReporting) {
    return true;
  }

  const {COUNTLY_API_KEY, COUNTLY_ALLOWED_BACKEND, BACKEND_REST} = Config.getConfig();

  const allowedBackendUrls =
    COUNTLY_ALLOWED_BACKEND?.split(',').map(url => {
      return url.trim();
    }) ?? [];
  const isEnabled =
    isNonEmptyString(COUNTLY_API_KEY) && allowedBackendUrls.length > 0 && allowedBackendUrls.includes(BACKEND_REST);

  return isEnabled;
}
