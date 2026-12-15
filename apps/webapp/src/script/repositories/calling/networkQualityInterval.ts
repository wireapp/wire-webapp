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

import {getStorage} from '../../util/localStorage';

export const NETWORK_QUALITY_INTERVAL_STORAGE_KEY = 'calling-network-quality-interval-seconds';
const intervals = {oneSecond: 1, fiveSeconds: 5, tenSeconds: 10, twentySeconds: 20, off: 0} as const;
export const NETWORK_QUALITY_INTERVALS = Object.values(intervals);
export type NetworkQualityInterval = (typeof NETWORK_QUALITY_INTERVALS)[number];
export const DEFAULT_NETWORK_QUALITY_INTERVAL: NetworkQualityInterval = intervals.tenSeconds;

export const isNetworkQualityInterval = (value: number): value is NetworkQualityInterval => {
  return NETWORK_QUALITY_INTERVALS.some(interval => {
    return interval === value;
  });
};

export const readStoredNetworkQualityInterval = (): NetworkQualityInterval => {
  try {
    const stored = getStorage()?.getItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY);
    return (
      NETWORK_QUALITY_INTERVALS.find(interval => {
        return String(interval) === stored;
      }) ?? DEFAULT_NETWORK_QUALITY_INTERVAL
    );
  } catch {
    return DEFAULT_NETWORK_QUALITY_INTERVAL;
  }
};

export const saveNetworkQualityInterval = (interval: NetworkQualityInterval): void => {
  try {
    getStorage()?.setItem(NETWORK_QUALITY_INTERVAL_STORAGE_KEY, String(interval));
  } catch {
    // Persistence is optional: blocked or full storage must not prevent changing the AVS interval.
  }
};
