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

import {isUndefined} from '@sindresorhus/is';

import {DEFAULT_NETWORK_QUALITY_INTERVAL} from './networkQualityInterval';
import type {ParticipantNetworkSample} from './networkStats.types';
import type {NetworkStatsHistoryEntry} from './networkStatsHistory';

export const qualityCheckIds = ['roundTrip', 'jitter', 'packetLoss'] as const;
export type QualityCheckId = (typeof qualityCheckIds)[number];

export const qualityThresholds = {
  roundTrip: {fair: 150, poorAbove: 300, unit: 'ms'},
  jitter: {fair: 30, poorAbove: 50, unit: 'ms'},
  packetLoss: {fair: 5, poorAbove: 10, unit: '%'},
} as const;

export const qualityTones = ['bad', 'warning', 'good', 'muted'] as const;
export type QualityTone = (typeof qualityTones)[number];

export const getQualityTone = (id: QualityCheckId, value: number | null | undefined): QualityTone => {
  if (value == null || !Number.isFinite(value) || value < 0) {
    return 'muted';
  }
  const {fair, poorAbove} = qualityThresholds[id];
  if (value > poorAbove) {
    return 'bad';
  }
  return value >= fair ? 'warning' : 'good';
};

// Assess received media only; the remote participant's overall connection is unknown.
export const receivedMediaQuality = (sample?: ParticipantNetworkSample): 'good' | 'fair' | 'poor' | 'unknown' => {
  const tones = [...(sample?.audio ?? []), ...(sample?.video ?? [])]
    .filter(track => {
      return Number.isFinite(track.bitrate) && track.bitrate > 0;
    })
    .flatMap(track => {
      return [getQualityTone('jitter', track.jitter), getQualityTone('packetLoss', track.loss)];
    });
  if (tones.includes('bad')) {
    return 'poor';
  }
  if (tones.includes('warning')) {
    return 'fair';
  }
  return tones.length > 0 && !tones.includes('muted') ? 'good' : 'unknown';
};

const confirmationSamples = 2;
const millisecondsPerSecond = 1000;
const maximumIntervalGap = 2;

/** Confirm a new rating with consecutive samples; pauses and missing data reset confirmation. */
export const stabilizedReceivedMediaQuality = (
  sample: ParticipantNetworkSample | undefined,
  history: NetworkStatsHistoryEntry[] = [],
  intervalSeconds: number = DEFAULT_NETWORK_QUALITY_INTERVAL,
  rateSample = receivedMediaQuality,
): ReturnType<typeof receivedMediaQuality> => {
  if (isUndefined(sample) || intervalSeconds === 0) {
    return 'unknown';
  }
  const entries = history.filter(entry => {
    return entry.receivedAt <= sample.receivedAt;
  });
  if (isUndefined(history.at(-1)?.sample) && (history.at(-1)?.receivedAt ?? 0) > sample.receivedAt) {
    return 'unknown';
  }
  if (entries.at(-1)?.receivedAt !== sample.receivedAt) {
    entries.push({receivedAt: sample.receivedAt, intervalSeconds, sample});
  }
  let stable: ReturnType<typeof receivedMediaQuality> = 'unknown';
  let candidate: ReturnType<typeof receivedMediaQuality> = 'unknown';
  let confirmations = 0;
  let previous: NetworkStatsHistoryEntry | undefined;
  for (const entry of entries) {
    if (previous?.receivedAt === entry.receivedAt) {
      continue;
    }
    if (
      !isUndefined(previous) &&
      entry.receivedAt - previous.receivedAt >
        Math.max(entry.intervalSeconds, previous.intervalSeconds) * millisecondsPerSecond * maximumIntervalGap
    ) {
      stable = 'unknown';
      candidate = 'unknown';
      confirmations = 0;
    }
    previous = entry;
    const rating = rateSample(entry.sample);
    if (rating === 'unknown') {
      stable = 'unknown';
      candidate = 'unknown';
      confirmations = 0;
      continue;
    }
    if (rating === stable || (stable === 'unknown' && rating === 'good')) {
      stable = rating;
      candidate = 'unknown';
      confirmations = 0;
      continue;
    }
    confirmations = candidate === rating ? confirmations + 1 : 1;
    candidate = rating;
    if (confirmations >= confirmationSamples) {
      stable = rating;
      candidate = 'unknown';
      confirmations = 0;
    }
  }
  return stable;
};

/** Stabilize each warning independently so an unrelated confirmed issue cannot expose a new spike. */
export const stabilizedReceivedMetricTone = (
  metric: 'jitter' | 'loss',
  sample: ParticipantNetworkSample | undefined,
  history: NetworkStatsHistoryEntry[],
  intervalSeconds: number,
): QualityTone => {
  const quality = stabilizedReceivedMediaQuality(sample, history, intervalSeconds, value => {
    const measurements = [...(value?.audio ?? []), ...(value?.video ?? [])]
      .filter(track => {
        return Number.isFinite(track.bitrate) && track.bitrate > 0;
      })
      .map(track => {
        return track[metric];
      })
      .filter(measurement => {
        return Number.isFinite(measurement) && measurement >= 0;
      });
    if (measurements.length === 0) {
      return 'unknown';
    }
    const tone = getQualityTone(metric === 'loss' ? 'packetLoss' : 'jitter', Math.max(...measurements));
    return ({good: 'good', warning: 'fair', bad: 'poor', muted: 'unknown'} as const)[tone];
  });
  return ({good: 'good', fair: 'warning', poor: 'bad', unknown: 'muted'} as const)[quality];
};
