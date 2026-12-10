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

import {createClock, type Clock, type TimeoutIdentifier} from '@enormora/clock/clock';
import {isUndefined} from '@sindresorhus/is';
import {observable} from 'knockout';

import type {ParticipantNetworkSample} from './networkStats.types';

const minutes = 5;
const secondsPerMinute = 60;
const millisecondsPerSecond = 1000;
const maximumPoints = 600;
export const NETWORK_STATS_HISTORY_WINDOW_MS = minutes * secondsPerMinute * millisecondsPerSecond;

export type NetworkStatsHistoryEntry = {
  receivedAt: number;
  intervalSeconds: number;
  sample?: ParticipantNetworkSample;
};

/** Call-local, bounded history. An entry without a sample marks an explicit pause. */
export class NetworkStatsHistory {
  readonly entries = observable<NetworkStatsHistoryEntry[]>([]);
  private expiryTimer: TimeoutIdentifier | undefined;

  constructor(
    private readonly onExpiry: () => void,
    private readonly clock: Clock = createClock(),
  ) {}

  append(sample: ParticipantNetworkSample, intervalSeconds: number): void {
    this.add({receivedAt: sample.receivedAt, intervalSeconds, sample});
  }

  pause(receivedAt = this.clock.currentUnixEpochMilliseconds): void {
    if (this.entries().length === 0) {
      return;
    }
    this.add({receivedAt, intervalSeconds: 0});
  }

  clear(): void {
    this.cancelExpiry();
    this.entries([]);
  }

  private add(entry: NetworkStatsHistoryEntry): void {
    const cutoff = this.clock.currentUnixEpochMilliseconds - NETWORK_STATS_HISTORY_WINDOW_MS;
    this.entries(
      [
        ...this.entries().filter(point => {
          return point.receivedAt > cutoff;
        }),
        entry,
      ].slice(-maximumPoints),
    );
    this.scheduleExpiry();
  }

  private scheduleExpiry(): void {
    this.cancelExpiry();
    const first = this.entries()[0];
    if (isUndefined(first)) {
      return;
    }
    this.expiryTimer = this.clock.setTimeout(
      () => {
        this.expiryTimer = undefined;
        const cutoff = this.clock.currentUnixEpochMilliseconds - NETWORK_STATS_HISTORY_WINDOW_MS;
        this.entries(
          this.entries().filter(point => {
            return point.receivedAt > cutoff;
          }),
        );
        this.onExpiry();
        this.scheduleExpiry();
      },
      Math.max(0, first.receivedAt + NETWORK_STATS_HISTORY_WINDOW_MS - this.clock.currentUnixEpochMilliseconds),
    );
  }

  private cancelExpiry(): void {
    if (!isUndefined(this.expiryTimer)) {
      this.clock.clearTimeout(this.expiryTimer);
      this.expiryTimer = undefined;
    }
  }
}
