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

import type {ReactNode} from 'react';

import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';
import type {
  ParticipantNetworkSample,
  NetworkAudioMetrics,
  NetworkVideoMetrics,
} from '../../repositories/calling/participantNetworkStats';

const gapTolerance = 1.5;
const millisecondsPerSecond = 1000;
const width = 240;
const height = 46;
const padding = 3;
const dotRadius = 1.2;
const lineWidth = 1.5;
const scaleHeadroom = 1.1;

export const historyColors = {bitrate: '#c43c91', jitter: '#8864c4', loss: '#358f9b'} as const;
export type HistoryPoint = {receivedAt: number; value: number};

export const videoIsAvailable = (track: NetworkAudioMetrics | NetworkVideoMetrics): track is NetworkVideoMetrics => {
  return 'width' in track && (track.fps > 0 || track.bitrate > 0);
};
export const networkTrackKey = (track: NetworkAudioMetrics, index: number): string => {
  return track.trackId ?? `track-${index}`;
};

/** Retains explicit pauses, missing tracks, unavailable metrics and missed callback intervals as gaps. */
export const networkHistorySegments = (
  history: NetworkStatsHistoryEntry[],
  select: (sample: ParticipantNetworkSample) => number | undefined,
  now: number,
): HistoryPoint[][] => {
  const segments: HistoryPoint[][] = [];
  let segment: HistoryPoint[] | undefined;
  let previous: NetworkStatsHistoryEntry | undefined;
  for (const entry of history) {
    if (entry.receivedAt <= now - NETWORK_STATS_HISTORY_WINDOW_MS || entry.receivedAt > now) {
      continue;
    }
    const value = entry.sample === undefined ? undefined : select(entry.sample);
    if (value === undefined || !Number.isFinite(value) || value < 0) {
      segment = undefined;
      previous = undefined;
      continue;
    }
    if (
      previous !== undefined &&
      entry.receivedAt - previous.receivedAt >
        Math.max(previous.intervalSeconds, entry.intervalSeconds) * millisecondsPerSecond * gapTolerance
    ) {
      segment = undefined;
    }
    if (segment === undefined) {
      segment = [];
      segments.push(segment);
    }
    segment.push({receivedAt: entry.receivedAt, value});
    previous = entry;
  }
  return segments;
};

export const NetworkStatsChart = ({
  history,
  select,
  now,
  label,
  color,
  format,
}: {
  history: NetworkStatsHistoryEntry[];
  select: (sample: ParticipantNetworkSample) => number | undefined;
  now: number;
  label: string;
  color: string;
  format: (value: number) => string;
}): ReactNode => {
  const segments = networkHistorySegments(history, select, now);
  if (segments.length === 0) {
    return null;
  }
  const peak = Math.max(
    0,
    ...segments.flatMap(segment => {
      return segment.map(point => {
        return point.value;
      });
    }),
  );
  const scale = Math.max(1, peak * scaleHeadroom);
  const positionX = (point: HistoryPoint): number => {
    return (
      padding +
      ((point.receivedAt - (now - NETWORK_STATS_HISTORY_WINDOW_MS)) / NETWORK_STATS_HISTORY_WINDOW_MS) *
        (width - padding - padding)
    );
  };
  const positionY = (point: HistoryPoint): number => {
    return height - padding - (point.value / scale) * (height - padding - padding);
  };
  return (
    <div css={{width: '100%', margin: '3px 0 7px'}}>
      <div css={{fontSize: 10, color: 'var(--gray-60)', textAlign: 'right'}}>Peak {format(peak)}</div>
      <svg
        role="img"
        aria-label={`${label} history over the last five minutes`}
        viewBox={`0 0 ${width} ${height}`}
        css={{width: '100%', height: 46, display: 'block'}}
      >
        <title>{label}: last five minutes. Gaps indicate unavailable measurements.</title>
        <path d={`M${padding} ${height - padding}H${width - padding}`} stroke="var(--separator-color)" />
        {segments.map((segment, index) => {
          return (
            <g key={index}>
              <polyline
                points={segment
                  .map(point => {
                    return `${positionX(point)},${positionY(point)}`;
                  })
                  .join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={lineWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {segment.map(point => {
                return (
                  <circle
                    key={point.receivedAt}
                    cx={positionX(point)}
                    cy={positionY(point)}
                    r={dotRadius}
                    fill={color}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
