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

import {observable} from 'knockout';

import type {ParticipantNetworkSample} from './participantNetworkStats';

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
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onExpiry: () => void) {}

  append(sample: ParticipantNetworkSample, intervalSeconds: number): void {
    this.add({receivedAt: sample.receivedAt, intervalSeconds, sample});
  }

  pause(receivedAt = Date.now()): void {
    if (this.entries().length === 0) {
      return;
    }
    this.add({receivedAt, intervalSeconds: 0});
  }

  clear(): void {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
    this.entries([]);
  }

  private add(entry: NetworkStatsHistoryEntry): void {
    const cutoff = Date.now() - NETWORK_STATS_HISTORY_WINDOW_MS;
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
    clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
    const first = this.entries()[0];
    if (first === undefined) {
      return;
    }
    this.expiryTimer = setTimeout(
      () => {
        const cutoff = Date.now() - NETWORK_STATS_HISTORY_WINDOW_MS;
        this.entries(
          this.entries().filter(point => {
            return point.receivedAt > cutoff;
          }),
        );
        this.onExpiry();
        this.scheduleExpiry();
      },
      Math.max(0, first.receivedAt + NETWORK_STATS_HISTORY_WINDOW_MS - Date.now()),
    );
  }
}
