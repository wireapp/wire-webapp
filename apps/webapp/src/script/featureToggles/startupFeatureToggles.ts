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

import {Maybe} from 'true-myth';
import {setHas} from 'ts-extras';

import {
  connectionQualityFeatureToggleName,
  StartupFeatureToggleName,
  startupFeatureToggleNames,
} from './startupFeatureToggleNames';

import {saveShowNetworkStatsOnTiles} from '../repositories/calling/networkStatsPreferences';
import {getStorage} from '../util/localStorage';

export const startupFeatureToggleQueryParameterName = 'enabled-features';
export const connectionQualityFeatureToggleStorageKey = 'calling-connection-quality-enabled';

export function saveConnectionQualityFeatureToggle(enabled: boolean): void {
  if (!enabled) {
    saveShowNetworkStatsOnTiles(false);
  }
  try {
    getStorage()?.setItem(connectionQualityFeatureToggleStorageKey, String(enabled));
  } catch {
    // Unavailable storage must not prevent changing the feature toggle through the URL.
  }
}

function readStoredConnectionQualityFeatureToggle(): boolean {
  try {
    return getStorage()?.getItem(connectionQualityFeatureToggleStorageKey) === 'true';
  } catch {
    return false;
  }
}

const allowedStartupFeatureToggleNameSet = new Set<StartupFeatureToggleName>(startupFeatureToggleNames);

export type StartupFeatureToggles = {
  readonly isFeatureToggleEnabled: (featureToggleName: StartupFeatureToggleName) => boolean;
  readonly enabledFeatureToggleNames: readonly StartupFeatureToggleName[];
};

function trimFeatureToggleName(featureToggleName: string): string {
  return featureToggleName.trim();
}

function isNonEmptyFeatureToggleName(featureToggleName: string): boolean {
  return featureToggleName.length > 0;
}

function toEnabledFeatureToggleNameList(serializedFeatureToggleNames: string): readonly StartupFeatureToggleName[] {
  return serializedFeatureToggleNames
    .split(',')
    .map(trimFeatureToggleName)
    .filter(isNonEmptyFeatureToggleName)
    .filter(featureToggleName => {
      return setHas(allowedStartupFeatureToggleNameSet, featureToggleName);
    });
}

function readEnabledFeatureToggleNameListFromLocationSearch(
  locationSearch: string,
): readonly StartupFeatureToggleName[] {
  const queryParameters = new URLSearchParams(locationSearch);
  const enabledFeatureTogglesParameterValue = queryParameters.get(startupFeatureToggleQueryParameterName);

  return Maybe.of(enabledFeatureTogglesParameterValue).map(toEnabledFeatureToggleNameList).unwrapOr([]);
}

export function createStartupFeatureTogglesFromLocationSearch(locationSearch: string): StartupFeatureToggles {
  const enabledFeatureToggleNameSet = new Set<StartupFeatureToggleName>(
    readEnabledFeatureToggleNameListFromLocationSearch(locationSearch),
  );

  if (readStoredConnectionQualityFeatureToggle()) {
    enabledFeatureToggleNameSet.add(connectionQualityFeatureToggleName);
  }

  return {
    isFeatureToggleEnabled(featureToggleName) {
      return enabledFeatureToggleNameSet.has(featureToggleName);
    },

    get enabledFeatureToggleNames() {
      return [...enabledFeatureToggleNameSet];
    },
  };
}
