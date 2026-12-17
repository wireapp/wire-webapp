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

import {useId, useState, type ReactNode} from 'react';

import {isUndefined} from '@sindresorhus/is';

import type {
  ParticipantNetworkSample,
  NetworkAudioMetrics,
  NetworkVideoMetrics,
} from '../../repositories/calling/networkStats.types';
import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';
import {translate} from '../../util/localizerUtil/translate';

const gapTolerance = 1.5;
const millisecondsPerSecond = 1000;
const width = 240;
const height = 46;
const padding = 3;
const dotRadius = 1.2;
const lineWidth = 1.5;
const scaleHeadroom = 1.1;
const markerRadius = 3;

export const historyColors = {bitrate: '#c43c91', jitter: '#8864c4', loss: '#358f9b'};
export type HistoryPoint = {receivedAt: number; value: number};

export const videoIsAvailable = (track: NetworkAudioMetrics | NetworkVideoMetrics): track is NetworkVideoMetrics => {
  return 'width' in track && (track.fps > 0 || track.bitrate > 0);
};
export const networkTrackKey = (track: NetworkAudioMetrics, index: number): string => {
  return track.trackId ?? `track-${index}`;
};

/** Present logical media, while retaining transport identities solely to split history at slot changes. */
export const summarizeNetworkMedia = (
  tracks: (NetworkAudioMetrics | NetworkVideoMetrics)[],
  kind: 'audio' | 'video',
): {metrics: NetworkAudioMetrics | NetworkVideoMetrics; sourceKey: string} | undefined => {
  const active = tracks
    .map((track, index) => {
      return {track, key: networkTrackKey(track, index)};
    })
    .filter(({track}) => {
      return kind === 'video'
        ? videoIsAvailable(track)
        : [track.bitrate, track.jitter, track.loss].some(value => {
            return value >= 0;
          });
    });
  if (active.length === 0) {
    return undefined;
  }
  const highest = (field: 'jitter' | 'loss'): number => {
    return Math.max(
      -1,
      ...active.map(({track}) => {
        return track[field];
      }),
    );
  };
  const metrics: NetworkAudioMetrics = {
    bitrate: active.every(({track}) => {
      return track.bitrate >= 0;
    })
      ? active.reduce((sum, {track}) => {
          return sum + track.bitrate;
        }, 0)
      : -1,
    jitter: highest('jitter'),
    loss: highest('loss'),
  };
  const reference = active.toSorted((left, right) => {
    const area = (track: NetworkAudioMetrics | NetworkVideoMetrics): number => {
      return 'width' in track ? track.width * track.height : 0;
    };
    const difference = area(right.track) - area(left.track);
    return difference !== 0 ? difference : left.key.localeCompare(right.key);
  })[0].track;
  return {
    metrics:
      kind === 'video' && 'width' in reference
        ? {...metrics, width: reference.width, height: reference.height, fps: reference.fps}
        : metrics,
    sourceKey: JSON.stringify(
      active
        .map(({key}) => {
          return key;
        })
        .toSorted(),
    ),
  };
};

/** Retains explicit pauses, missing tracks, unavailable metrics and missed callback intervals as gaps. */
export const networkHistorySegments = (
  history: NetworkStatsHistoryEntry[],
  select: (sample: ParticipantNetworkSample) => number | undefined,
  now: number,
  sourceKey?: (sample: ParticipantNetworkSample) => string | undefined,
): HistoryPoint[][] => {
  const segments: HistoryPoint[][] = [];
  let segment: HistoryPoint[] | undefined;
  let previous: NetworkStatsHistoryEntry | undefined;
  let previousSource: string | undefined;
  for (const entry of history) {
    if (entry.receivedAt <= now - NETWORK_STATS_HISTORY_WINDOW_MS || entry.receivedAt > now) {
      continue;
    }
    const value = isUndefined(entry.sample) ? undefined : select(entry.sample);
    const source = isUndefined(entry.sample) ? undefined : sourceKey?.(entry.sample);
    if (isUndefined(value) || !Number.isFinite(value) || value < 0) {
      segment = undefined;
      previous = undefined;
      continue;
    }
    if (
      !isUndefined(previous) &&
      (source !== previousSource ||
        entry.receivedAt - previous.receivedAt >
          Math.max(previous.intervalSeconds, entry.intervalSeconds) * millisecondsPerSecond * gapTolerance)
    ) {
      segment = undefined;
    }
    if (isUndefined(segment)) {
      segment = [];
      segments.push(segment);
    }
    segment.push({receivedAt: entry.receivedAt, value});
    previous = entry;
    previousSource = source;
  }
  return segments;
};

export const nearestNetworkHistoryPoint = (
  segments: HistoryPoint[][],
  receivedAt: number,
): HistoryPoint | undefined => {
  for (const segment of segments) {
    const first = segment[0];
    const last = segment[segment.length - 1];
    if (isUndefined(first) || isUndefined(last) || receivedAt < first.receivedAt || receivedAt > last.receivedAt) {
      continue;
    }
    return segment.reduce((nearest, point) => {
      return Math.abs(point.receivedAt - receivedAt) < Math.abs(nearest.receivedAt - receivedAt) ? point : nearest;
    }, first);
  }
  return undefined;
};

export const NetworkStatsChart = ({
  history,
  select,
  now,
  label,
  color,
  format,
  sourceKey,
}: {
  history: NetworkStatsHistoryEntry[];
  select: (sample: ParticipantNetworkSample) => number | undefined;
  now: number;
  label: string;
  color: string;
  format: (value: number) => string;
  sourceKey?: (sample: ParticipantNetworkSample) => string | undefined;
}): ReactNode => {
  const gradientId = useId();
  const tooltipId = useId();
  const [hover, setHover] = useState<{time: number; exact: boolean} | null>(null);
  const segments = networkHistorySegments(history, select, now, sourceKey);
  let hoveredPoint: HistoryPoint | undefined;
  if (hover !== null) {
    hoveredPoint = hover.exact
      ? segments.flat().find(point => {
          return point.receivedAt === hover.time;
        })
      : nearestNetworkHistoryPoint(segments, hover.time);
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
    <div css={{position: 'relative', width: '100%', height: 72, flexShrink: 0, margin: '3px 0 7px'}}>
      <div
        css={{
          height: 14,
          lineHeight: '14px',
          fontSize: 10,
          color: 'var(--gray-60)',
          textAlign: 'right',
          whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
          visibility: isUndefined(hoveredPoint) ? 'visible' : 'hidden',
        }}
      >
        {segments.length === 0
          ? translate('videoCallStatsNoMeasurements')
          : translate('videoCallStatsPeak', {value: format(peak)})}
      </div>
      {!isUndefined(hoveredPoint) && (
        <div
          id={tooltipId}
          role="tooltip"
          css={{
            position: 'absolute',
            top: 0,
            right: 0,
            zIndex: 1,
            pointerEvents: 'none',
            padding: '1px 5px',
            borderRadius: 4,
            background: 'var(--app-bg)',
            color: 'var(--main-color)',
            border: '1px solid var(--separator-color)',
            fontSize: 10,
            lineHeight: '14px',
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {new Date(hoveredPoint.receivedAt).toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}{' '}
          · {format(hoveredPoint.value)}
        </div>
      )}
      <div css={{display: 'flex', height: 46, gap: 5}}>
        <div
          aria-hidden="true"
          css={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            flex: '0 0 52px',
            fontSize: 9,
            lineHeight: '12px',
            textAlign: 'right',
            color: 'var(--gray-60)',
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>{format(scale)}</span>
          <span>{format(0)}</span>
        </div>
        <svg
          role="img"
          aria-label={translate('videoCallStatsHistoryLabel', {label})}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-describedby={isUndefined(hoveredPoint) ? undefined : tooltipId}
          css={{width: '100%', minWidth: 0, height: 46, display: 'block'}}
          onMouseMove={event => {
            const bounds = event.currentTarget.getBoundingClientRect();
            if (bounds.width <= 0) {
              setHover(null);
              return;
            }
            const exactTime = event.target instanceof Element ? event.target.getAttribute('data-history-time') : null;
            if (exactTime !== null && exactTime.trim() !== '' && Number.isFinite(Number(exactTime))) {
              setHover({time: Number(exactTime), exact: true});
              return;
            }
            const position = ((event.clientX - bounds.left) / bounds.width) * width;
            const time =
              now -
              NETWORK_STATS_HISTORY_WINDOW_MS +
              ((position - padding) / (width - padding - padding)) * NETWORK_STATS_HISTORY_WINDOW_MS;
            setHover({time, exact: false});
          }}
          onMouseLeave={() => {
            setHover(null);
          }}
        >
          <title>{translate('videoCallStatsHistoryTitle', {label})}</title>
          <desc>{translate('videoCallStatsHistoryDescription', {minimum: format(0), maximum: format(scale)})}</desc>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2={height - padding} gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={color} stopOpacity="0.24" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`M${padding} ${height - padding}H${width - padding}`} stroke="var(--separator-color)" />
          {segments.map((segment, index) => {
            const first = segment[0];
            const last = segment[segment.length - 1];
            return (
              <g key={index}>
                {!isUndefined(first) && !isUndefined(last) && segment.length > 1 && (
                  <path
                    d={`M${positionX(first)},${height - padding} ${segment
                      .map(point => {
                        return `L${positionX(point)},${positionY(point)}`;
                      })
                      .join(' ')} L${positionX(last)},${height - padding} Z`}
                    fill={`url(#${gradientId})`}
                    stroke="none"
                  />
                )}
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
                      data-history-time={point.receivedAt}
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
          {!isUndefined(hoveredPoint) && (
            <g pointerEvents="none">
              <line
                x1={positionX(hoveredPoint)}
                x2={positionX(hoveredPoint)}
                y1={padding}
                y2={height - padding}
                stroke={color}
                strokeOpacity="0.4"
                strokeDasharray="2 2"
              />
              <circle
                cx={positionX(hoveredPoint)}
                cy={positionY(hoveredPoint)}
                r={markerRadius}
                fill={color}
                stroke="var(--app-bg-secondary)"
                strokeWidth={lineWidth}
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
