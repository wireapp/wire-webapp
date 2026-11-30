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

import {createContext, useContext, useEffect, useId, useState, type ReactNode} from 'react';

import {Button, Dialog, DialogTrigger, Popover} from 'react-aria-components';

import {QUALITY} from '@wireapp/avs';

import {NetworkStatsChart, historyColors, summarizeNetworkMedia} from './networkStatsChart';
import {
  networkStatsButton,
  networkStatsDialog,
  networkStatsPopover,
  networkStatsRows,
  networkStatsToolbarIcon,
} from './ParticipantNetworkStats.styles';

import {
  DEFAULT_NETWORK_QUALITY_INTERVAL,
  NETWORK_QUALITY_INTERVALS,
  isNetworkQualityInterval,
  type NetworkQualityInterval,
} from '../../repositories/calling/networkQualityInterval';
import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';
import type {
  ParticipantNetworkSample,
  NetworkAudioMetrics,
  NetworkVideoMetrics,
} from '../../repositories/calling/participantNetworkStats';
import {ChevronDownIcon} from '../../uiKit/dataDisplay/icon/chevronDownIcon';
import {CloseIcon} from '../../uiKit/dataDisplay/icon/closeIcon';
import {StatisticsIcon} from '../../uiKit/dataDisplay/icon/statisticsIcon';
import {NetworkIcon} from '../icon';

type NetworkStatsSettings = {
  intervalSeconds?: NetworkQualityInterval;
  onIntervalChange?: (interval: NetworkQualityInterval) => void;
};
type OpenStats = {id: string | null; setId: (id: string | null) => void} & NetworkStatsSettings;
const OpenStatsContext = createContext<OpenStats | null>(null);

export const ParticipantNetworkStatsProvider = ({
  children,
  intervalSeconds = DEFAULT_NETWORK_QUALITY_INTERVAL,
  onIntervalChange,
}: {children: ReactNode} & NetworkStatsSettings): ReactNode => {
  const [id, setId] = useState<string | null>(null);
  return (
    <OpenStatsContext.Provider value={{id, setId, intervalSeconds, onIntervalChange}}>
      {children}
    </OpenStatsContext.Provider>
  );
};

const qualityLabels: Record<number, string> = {
  [QUALITY.NORMAL]: 'Good',
  [QUALITY.MEDIUM]: 'Fair',
  [QUALITY.POOR]: 'Poor',
  [QUALITY.NETWORK_PROBLEM]: 'Network problem',
  [QUALITY.RECONNECTING]: 'Reconnecting',
};
const qualityColors: Record<number, string> = {
  [QUALITY.NORMAL]: '#27883e',
  [QUALITY.MEDIUM]: '#b56a12',
  [QUALITY.POOR]: '#c62828',
  [QUALITY.NETWORK_PROBLEM]: '#c62828',
  [QUALITY.RECONNECTING]: '#c62828',
};
const decimalPlaces = 2;
const bitsPerKilobit = 1000;
const bitsPerMegabit = 1000000;
const metric = (value: number | undefined, suffix: string): string => {
  return value === undefined || !Number.isFinite(value) || value < 0
    ? '—'
    : `${Number(value.toFixed(decimalPlaces))}${suffix}`;
};
const bitrate = (value: number | undefined): string => {
  if (value === undefined || value < 0) {
    return '—';
  }
  return value >= bitsPerMegabit
    ? metric(value / bitsPerMegabit, ' Mbit/s')
    : metric(value / bitsPerKilobit, ' kbit/s');
};

const StatRows = ({rows, charts = {}}: {rows: [string, string][]; charts?: Record<string, ReactNode>}): ReactNode => {
  return (
    <dl css={networkStatsRows}>
      {rows.map(([label, value]) => {
        return (
          <div key={label} css={{flexWrap: 'wrap'}}>
            <dt
              title={
                label === 'Jitter' || label === 'Packet loss'
                  ? 'Highest reported value across active media streams'
                  : undefined
              }
            >
              {label}
            </dt>
            <dd>{value}</dd>
            {charts[label] !== undefined && <div css={{width: '100%'}}>{charts[label]}</div>}
          </div>
        );
      })}
    </dl>
  );
};

const MediaStats = ({
  label,
  tracks,
  history,
  showCharts,
  now,
  isScreensharing = false,
}: {
  label: 'Audio' | 'Video';
  tracks: (NetworkAudioMetrics | NetworkVideoMetrics)[];
  history: NetworkStatsHistoryEntry[];
  showCharts: boolean;
  now: number;
  isScreensharing?: boolean;
}): ReactNode => {
  const mediaTitle = label === 'Video' && isScreensharing ? 'Video (Screenshare)' : label;
  const kind = label === 'Video' ? 'video' : 'audio';
  const current = summarizeNetworkMedia(tracks, kind);
  const hasHistory =
    showCharts &&
    history.some(entry => {
      return (
        entry.receivedAt > now - NETWORK_STATS_HISTORY_WINDOW_MS &&
        entry.sample !== undefined &&
        summarizeNetworkMedia(entry.sample[kind], kind) !== undefined
      );
    });
  if (current === undefined && !hasHistory) {
    return (
      <section aria-label={`${mediaTitle} statistics`}>
        <h3>{mediaTitle}</h3>
        <p css={{color: 'var(--gray-60)', margin: '5px 0'}}>{label === 'Video' ? 'No video' : 'No audio'}</p>
      </section>
    );
  }
  const track = current?.metrics;
  const video = track !== undefined && 'width' in track ? track : undefined;
  const rows: [string, string][] = [
    ['Bandwidth', track === undefined ? '' : bitrate(track.bitrate)],
    ['Jitter', track === undefined ? '' : metric(track.jitter, ' ms')],
    ['Packet loss', track === undefined ? '' : metric(track.loss, '%')],
  ];
  if (label === 'Video' && track !== undefined) {
    rows.push(
      [
        'Resolution',
        video !== undefined && video.width > 0 && video.height > 0 ? `${video.width} × ${video.height}` : '—',
      ],
      ['Frame rate', metric(video?.fps, ' fps')],
    );
  }
  const charts: Record<string, ReactNode> = {};
  if (showCharts) {
    for (const [title, field, color, format] of [
      ['Bandwidth', 'bitrate', historyColors.bitrate, bitrate],
      [
        'Jitter',
        'jitter',
        historyColors.jitter,
        (value: number) => {
          return metric(value, ' ms');
        },
      ],
      [
        'Packet loss',
        'loss',
        historyColors.loss,
        (value: number) => {
          return metric(value, '%');
        },
      ],
    ] as const) {
      charts[title] = (
        <NetworkStatsChart
          history={history}
          now={now}
          color={color}
          label={`${label} ${title}`}
          format={format}
          select={sample => {
            return summarizeNetworkMedia(sample[kind], kind)?.metrics[field];
          }}
          sourceKey={sample => {
            return summarizeNetworkMedia(sample[kind], kind)?.sourceKey;
          }}
        />
      );
    }
  }
  return (
    <section aria-label={`${mediaTitle} statistics`}>
      <h3>{mediaTitle}</h3>
      {track === undefined && (
        <p css={{color: 'var(--gray-60)', margin: '5px 0'}}>{label === 'Video' ? 'No video' : 'No audio'}</p>
      )}
      <StatRows rows={rows} charts={charts} />
      {showCharts && (
        <div css={{display: 'flex', justifyContent: 'space-between', color: 'var(--gray-60)', fontSize: 10}}>
          <span>5 min ago</span>
          <span>Now</span>
        </div>
      )}
    </section>
  );
};

export const ParticipantNetworkStats = ({
  name,
  isSelf,
  variant = 'tile',
  sample,
  history = [],
  isScreensharing = false,
}: {
  name: string;
  isSelf: boolean;
  variant?: 'tile' | 'toolbar';
  sample?: ParticipantNetworkSample;
  history?: NetworkStatsHistoryEntry[];
  isScreensharing?: boolean;
}): ReactNode => {
  const id = useId();
  const shared = useContext(OpenStatsContext);
  const intervalSeconds = shared?.intervalSeconds ?? DEFAULT_NETWORK_QUALITY_INTERVAL;
  const [intervalError, setIntervalError] = useState<string | null>(null);
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = shared === null ? localOpen : shared.id === id;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setNow(Date.now());
    const refreshMs = 1000;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, refreshMs);
    return () => {
      clearInterval(timer);
    };
  }, [isOpen]);
  const quality = sample?.quality;
  const qualityLabel = quality == null ? 'Unknown' : (qualityLabels[quality] ?? 'Unknown');
  const qualityColor = quality == null ? 'var(--gray-60)' : (qualityColors[quality] ?? 'var(--gray-60)');
  const connection = sample?.connection;
  const connectedTo = sample?.peer === undefined ? '—' : {Server: 'SFT', User: 'Peer', Unknown: '—'}[sample.peer];
  let route = '—';
  const localCandidate = connection?.local_cand ?? connection?.candidate;
  if (localCandidate === 'Relay' || connection?.remote_cand === 'Relay') {
    route = 'TURN relay';
  } else if (localCandidate !== undefined && localCandidate !== 'Unknown' && localCandidate !== '???') {
    route = 'Direct';
  }
  const isToolbar = variant === 'toolbar';
  const isOff = intervalSeconds === 0;
  const label = isToolbar ? 'My connection statistics' : `Network statistics for ${name}`;
  const setOpen = (open: boolean): void => {
    if (shared === null) {
      setLocalOpen(open);
    } else if (open) {
      shared.setId(id);
    } else if (shared.id === id) {
      shared.setId(null);
    }
  };

  return (
    <div
      role="presentation"
      css={isToolbar ? undefined : {position: 'absolute', top: 8, left: 8, zIndex: 5}}
      onDoubleClick={event => {
        event.stopPropagation();
      }}
      onKeyDown={event => {
        event.stopPropagation();
      }}
    >
      <DialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
        <Button
          css={isToolbar ? undefined : networkStatsButton}
          className={isToolbar ? 'video-controls__button_primary' : undefined}
          aria-label={isToolbar && isOff ? `${label} (off)` : label}
          data-uie-name="network-stats-trigger"
        >
          {isToolbar ? (
            <span css={networkStatsToolbarIcon(isOff)}>
              <StatisticsIcon width={18} height={18} />
              {isOff && <span aria-hidden="true">OFF</span>}
            </span>
          ) : (
            <NetworkIcon width={18} height={18} css={{'& path': {fill: 'currentColor'}}} />
          )}
        </Button>
        <Popover css={networkStatsPopover} placement={isToolbar ? 'top end' : 'bottom start'} offset={8} isNonModal>
          <Dialog css={networkStatsDialog} aria-label={label}>
            <header>
              <div>
                <strong>{isToolbar ? 'My connection' : name}</strong>
                <small>
                  {sample === undefined
                    ? 'Network statistics'
                    : `Updated ${new Date(sample.receivedAt).toLocaleTimeString()}`}
                </small>
              </div>
              <Button
                aria-label="Close network statistics"
                onPress={() => {
                  setOpen(false);
                }}
              >
                <CloseIcon width={12} height={12} color="currentColor" aria-hidden="true" />
              </Button>
            </header>
            {isSelf && (
              <div css={{marginBottom: 12}}>
                <label css={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12}}>
                  Update interval
                  <span css={{position: 'relative', display: 'inline-flex', flexShrink: 0, minWidth: 104}}>
                    <select
                      value={intervalSeconds}
                      disabled={shared?.onIntervalChange === undefined}
                      css={{
                        appearance: 'none',
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '8px 30px 8px 10px',
                        lineHeight: '18px',
                        cursor: 'pointer',
                        borderRadius: 6,
                        background: 'var(--app-bg)',
                        color: 'var(--main-color)',
                        border: '1px solid var(--separator-color)',
                      }}
                      onChange={event => {
                        const interval = Number(event.target.value);
                        if (!isNetworkQualityInterval(interval)) {
                          return;
                        }
                        try {
                          shared?.onIntervalChange?.(interval);
                          setIntervalError(null);
                        } catch (error) {
                          setIntervalError(
                            error instanceof Error ? error.message : 'Could not change the statistics interval.',
                          );
                        }
                      }}
                    >
                      {NETWORK_QUALITY_INTERVALS.map(interval => {
                        return (
                          <option key={interval} value={interval}>
                            {interval === 0 ? 'Off' : `${interval} ${interval === 1 ? 'second' : 'seconds'}`}
                          </option>
                        );
                      })}
                    </select>
                    <ChevronDownIcon
                      width={12}
                      height={12}
                      color="currentColor"
                      aria-hidden="true"
                      css={{
                        position: 'absolute',
                        right: 10,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        pointerEvents: 'none',
                      }}
                    />
                  </span>
                </label>
                <small>Applies to all participants.</small>
                {intervalError !== null && <p role="alert">{intervalError}</p>}
              </div>
            )}
            {intervalSeconds === 0 && <p role="status">Statistics are off.</p>}
            {intervalSeconds !== 0 && sample === undefined && <p role="status">Waiting for AVS statistics…</p>}
            {(isSelf || quality != null) && (
              <div className="quality">
                <span>Connectivity quality</span>
                <strong>
                  <i css={{background: qualityColor}} />
                  {qualityLabel}
                </strong>
              </div>
            )}
            {isSelf && (
              <section aria-label="Connection statistics">
                <h3>Connection</h3>
                <StatRows
                  rows={[
                    ['Connected to', connectedTo],
                    ['Route', route],
                    ['Protocol', connection?.local_proto ?? connection?.protocol ?? '—'],
                  ]}
                />
                <StatRows
                  rows={[['Connection RTT', metric(sample?.rttMs ?? undefined, ' ms')]]}
                  charts={
                    isOpen
                      ? {
                          'Connection RTT': (
                            <NetworkStatsChart
                              history={history}
                              now={now}
                              label="Connection RTT"
                              color={historyColors.bitrate}
                              format={value => {
                                return metric(value, ' ms');
                              }}
                              select={point => {
                                return point.rttMs ?? undefined;
                              }}
                            />
                          ),
                        }
                      : {}
                  }
                />
              </section>
            )}
            <MediaStats label="Audio" tracks={sample?.audio ?? []} history={history} showCharts={isOpen} now={now} />
            <MediaStats
              label="Video"
              tracks={sample?.video ?? []}
              history={history}
              showCharts={isOpen}
              now={now}
              isScreensharing={isScreensharing}
            />
          </Dialog>
        </Popover>
      </DialogTrigger>
    </div>
  );
};
