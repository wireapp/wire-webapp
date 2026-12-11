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

import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';

import {isUndefined} from '@sindresorhus/is';

import {QUALITY} from '@wireapp/avs';

import {NetworkStatsChart, historyColors, summarizeNetworkMedia} from './networkStatsChart';
import {networkStatsPanel, networkStatsRows} from './participantNetworkStats.styles';

import {
  DEFAULT_NETWORK_QUALITY_INTERVAL,
  NETWORK_QUALITY_INTERVALS,
  isNetworkQualityInterval,
  type NetworkQualityInterval,
} from '../../repositories/calling/networkQualityInterval';
import type {
  ParticipantNetworkSample,
  NetworkAudioMetrics,
  NetworkVideoMetrics,
} from '../../repositories/calling/networkStats.types';
import {
  NETWORK_STATS_HISTORY_WINDOW_MS,
  type NetworkStatsHistoryEntry,
} from '../../repositories/calling/networkStatsHistory';
import {
  readStoredShowNetworkStatsOnTiles,
  saveShowNetworkStatsOnTiles,
} from '../../repositories/calling/networkStatsPreferences';
import type {NetworkStatsViewParticipant} from '../../repositories/calling/networkStatsSource';
import {ChevronDownIcon} from '../../uiKit/dataDisplay/icon/chevronDownIcon';
import {translate} from '../../util/localizerUtil/translate';
import type {TranslationKey} from '../../util/localizerUtil/translationTypes';

type NetworkStatsSettings = {
  connectionQualityEnabled?: boolean;
  intervalSeconds?: NetworkQualityInterval;
  onIntervalChange?: (interval: NetworkQualityInterval) => void;
  showOnTiles?: boolean;
  onShowOnTilesChange?: (show: boolean) => void;
  requestedParticipant?: NetworkStatsViewParticipant | null;
  onParticipantRequest?: (participant: NetworkStatsViewParticipant | null) => void;
};
const NetworkStatsContext = createContext<NetworkStatsSettings>({intervalSeconds: DEFAULT_NETWORK_QUALITY_INTERVAL});

export const ParticipantNetworkStatsProvider = ({
  children,
  intervalSeconds = DEFAULT_NETWORK_QUALITY_INTERVAL,
  onIntervalChange,
  connectionQualityEnabled = false,
}: {children: ReactNode} & Pick<
  NetworkStatsSettings,
  'intervalSeconds' | 'onIntervalChange' | 'connectionQualityEnabled'
>): ReactNode => {
  const [showOnTiles, setShowOnTiles] = useState(() => {
    return connectionQualityEnabled && readStoredShowNetworkStatsOnTiles();
  });
  const [requestedParticipant, setRequestedParticipant] = useState<NetworkStatsViewParticipant | null>(null);
  useEffect(() => {
    if (!connectionQualityEnabled) {
      setShowOnTiles(false);
      saveShowNetworkStatsOnTiles(false);
    }
  }, [connectionQualityEnabled]);
  return (
    <NetworkStatsContext.Provider
      value={{
        intervalSeconds,
        connectionQualityEnabled,
        onIntervalChange,
        showOnTiles: connectionQualityEnabled && showOnTiles,
        onShowOnTilesChange: show => {
          const enabled = connectionQualityEnabled && show;
          setShowOnTiles(enabled);
          saveShowNetworkStatsOnTiles(enabled);
        },
        requestedParticipant,
        onParticipantRequest: setRequestedParticipant,
      }}
    >
      {children}
    </NetworkStatsContext.Provider>
  );
};

const statsLabels = new Map<string, TranslationKey>(
  Object.entries({
    'Connection statistics': 'videoCallStatsTitle',
    'Participant statistics': 'videoCallStatsParticipants',
    Good: 'videoCallStatsGood',
    Fair: 'videoCallStatsFair',
    Poor: 'videoCallStatsPoor',
    'Network problem': 'videoCallStatsNetworkProblem',
    Reconnecting: 'videoCallStatsReconnecting',
    Unknown: 'videoCallStatsUnknown',
    Audio: 'videoCallStatsAudio',
    Video: 'videoCallStatsVideo',
    'Video (Screenshare)': 'videoCallStatsScreenshareVideo',
    Screenshare: 'videoCallStatsScreenshare',
    'No active media': 'videoCallStatsNoActiveMedia',
    'No video': 'videoCallStatsNoVideo',
    'No audio': 'videoCallStatsNoAudio',
    Bandwidth: 'videoCallStatsBandwidth',
    Jitter: 'videoCallStatsJitter',
    'Packet loss': 'videoCallStatsPacketLoss',
    Resolution: 'videoCallStatsResolution',
    'Frame rate': 'videoCallStatsFrameRate',
    'Connected to': 'videoCallStatsConnectedTo',
    Server: 'videoCallStatsServer',
    Route: 'videoCallStatsRoute',
    Protocol: 'videoCallStatsProtocol',
    'Connection RTT': 'videoCallStatsRtt',
    Direct: 'videoCallStatsDirect',
    'TURN relay': 'videoCallStatsTurnRelay',
    Peer: 'videoCallStatsPeer',
    'Update interval': 'videoCallStatsInterval',
    'Applies to all participants.': 'videoCallStatsIntervalHint',
    'Connectivity quality': 'videoCallStatsQuality',
    Off: 'videoCallStatsOff',
    'Statistics are off.': 'videoCallStatsOffMessage',
    'My connection': 'videoCallStatsMyConnection',
    'Highest reported value across active media streams': 'videoCallStatsHighest',
    '5 min ago': 'videoCallStatsHistoryStart',
    Now: 'videoCallStatsNow',
    Sending: 'videoCallStatsSending',
    Receiving: 'videoCallStatsReceiving',
    'No measurements yet': 'videoCallStatsNoMeasurements',
    'Could not change the statistics interval.': 'videoCallStatsIntervalError',
  } satisfies Record<string, TranslationKey>),
);
export const translateStatsLabel = (label: string): string => {
  const key = statsLabels.get(label);
  return isUndefined(key) ? label : translate(key);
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

export const networkQualityStatus = (quality: number | null | undefined): {label: string; color: string} => {
  return {
    label: quality == null ? 'Unknown' : (qualityLabels[quality] ?? 'Unknown'),
    color: quality == null ? 'var(--gray-60)' : (qualityColors[quality] ?? 'var(--gray-60)'),
  };
};
const decimalPlaces = 2;
const bitsPerKilobit = 1000;
const bitsPerMegabit = 1000000;
const metric = (value: number | undefined, suffix: string): string => {
  return isUndefined(value) || !Number.isFinite(value) || value < 0
    ? '—'
    : `${Number(value.toFixed(decimalPlaces))}${suffix}`;
};
export const formatNetworkBitrate = (value: number | undefined): string => {
  if (isUndefined(value) || value < 0) {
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
                  ? translateStatsLabel('Highest reported value across active media streams')
                  : undefined
              }
            >
              {translateStatsLabel(label)}
            </dt>
            <dd>{value}</dd>
            {!isUndefined(charts[label]) && <div css={{width: '100%'}}>{charts[label]}</div>}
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
  isMuted = false,
}: {
  label: 'Audio' | 'Video';
  tracks: (NetworkAudioMetrics | NetworkVideoMetrics)[];
  history: NetworkStatsHistoryEntry[];
  showCharts: boolean;
  now: number;
  isScreensharing?: boolean;
  isMuted?: boolean;
}): ReactNode => {
  const mediaTitle = translateStatsLabel(label === 'Video' && isScreensharing ? 'Video (Screenshare)' : label);
  const kind = label === 'Video' ? 'video' : 'audio';
  const current = isMuted ? undefined : summarizeNetworkMedia(tracks, kind);
  const hasHistory =
    showCharts &&
    history.some(entry => {
      return (
        entry.receivedAt > now - NETWORK_STATS_HISTORY_WINDOW_MS &&
        !isUndefined(entry.sample) &&
        !(kind === 'audio' && entry.sample.audioMuted === true) &&
        !isUndefined(summarizeNetworkMedia(entry.sample[kind], kind))
      );
    });
  if (isUndefined(current) && !hasHistory) {
    return (
      <section aria-label={translate('videoCallStatsMediaRegion', {media: mediaTitle})}>
        <h3>{mediaTitle}</h3>
        <p css={{color: 'var(--gray-60)', margin: '5px 0'}}>
          {translateStatsLabel(label === 'Video' ? 'No video' : 'No audio')}
        </p>
      </section>
    );
  }
  const track = current?.metrics;
  const video = !isUndefined(track) && 'width' in track ? track : undefined;
  const bandwidth = isMuted ? 0 : track?.bitrate;
  const rows: [string, string][] = [
    ['Bandwidth', isUndefined(bandwidth) ? '' : formatNetworkBitrate(bandwidth)],
    ['Jitter', isUndefined(track) ? '' : metric(track.jitter, ' ms')],
    ['Packet loss', isUndefined(track) ? '' : metric(track.loss, '%')],
  ];
  if (label === 'Video' && !isUndefined(track)) {
    rows.push(
      [
        'Resolution',
        !isUndefined(video) && video.width > 0 && video.height > 0 ? `${video.width} × ${video.height}` : '—',
      ],
      ['Frame rate', metric(video?.fps, ' fps')],
    );
  }
  const charts: Record<string, ReactNode> = {};
  if (showCharts) {
    const chartDefinitions: readonly (readonly [
      string,
      'bitrate' | 'jitter' | 'loss',
      string,
      (value: number) => string,
    ])[] = [
      ['Bandwidth', 'bitrate', historyColors.bitrate, formatNetworkBitrate],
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
    ];
    for (const [title, field, color, format] of chartDefinitions) {
      charts[title] = (
        <NetworkStatsChart
          history={history}
          now={now}
          color={color}
          label={`${translateStatsLabel(label)} ${translateStatsLabel(title)}`}
          format={format}
          select={sample => {
            if (kind === 'audio' && sample.audioMuted === true) {
              return field === 'bitrate' ? 0 : undefined;
            }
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
    <section aria-label={translate('videoCallStatsMediaRegion', {media: mediaTitle})}>
      <h3>{mediaTitle}</h3>
      {isUndefined(track) && (
        <p css={{color: 'var(--gray-60)', margin: '5px 0'}}>
          {translateStatsLabel(label === 'Video' ? 'No video' : 'No audio')}
        </p>
      )}
      <StatRows rows={rows} charts={charts} />
      {showCharts && (
        <div css={{display: 'flex', justifyContent: 'space-between', color: 'var(--gray-60)', fontSize: 10}}>
          <span>{translateStatsLabel('5 min ago')}</span>
          <span>{translateStatsLabel('Now')}</span>
        </div>
      )}
    </section>
  );
};

export const useNetworkStatsSettings = (): NetworkStatsSettings => {
  return useContext(NetworkStatsContext);
};

export const ParticipantNetworkStats = ({
  name,
  isSelf,
  sample,
  history = [],
  isScreensharing = false,
  sections = 'all',
  connectionSummary = false,
  compactSettings = false,
  isAudioMuted = false,
}: {
  name: string;
  isSelf: boolean;
  sections?: 'all' | 'connection' | 'media' | 'settings';
  connectionSummary?: boolean;
  compactSettings?: boolean;
  sample?: ParticipantNetworkSample;
  history?: NetworkStatsHistoryEntry[];
  isScreensharing?: boolean;
  isAudioMuted?: boolean;
}): ReactNode => {
  const shared = useContext(NetworkStatsContext);
  const intervalSeconds = shared?.intervalSeconds ?? DEFAULT_NETWORK_QUALITY_INTERVAL;
  const [intervalError, setIntervalError] = useState<string | null>(null);
  const isOff = intervalSeconds === 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (isOff) {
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
  }, [isOff]);
  const hasConnectionStats =
    !isUndefined(sample) &&
    ((sample.quality !== null && !isUndefined(qualityLabels[sample.quality])) ||
      (sample.rttMs !== null && Number.isFinite(sample.rttMs) && sample.rttMs > 0));
  const quality = sample?.quality;
  const audioHistory =
    isSelf && isAudioMuted && !isOff && !isUndefined(sample)
      ? [...history, {receivedAt: now, intervalSeconds, sample: {...sample, receivedAt: now, audioMuted: true}}]
      : history;
  const {label: qualityLabel, color: qualityColor} = networkQualityStatus(quality);
  const connection = sample?.connection;
  const connectedTo = isUndefined(sample?.peer) ? '—' : {Server: 'Server', User: 'Peer', Unknown: '—'}[sample.peer];
  let route = '—';
  const localCandidate = connection?.local_cand ?? connection?.candidate;
  if (localCandidate === 'Relay' || connection?.remote_cand === 'Relay') {
    route = translateStatsLabel('TURN relay');
  } else if (!isUndefined(localCandidate) && localCandidate !== 'Unknown' && localCandidate !== '???') {
    route = translateStatsLabel('Direct');
  }
  const content = (
    <>
      {sections !== 'media' && sections !== 'settings' && !connectionSummary && (isOff || !hasConnectionStats) && (
        <p role="status" css={{margin: '0 0 20px'}}>
          {isOff ? translateStatsLabel('Statistics are off.') : translate('videoCallStatsWaiting')}
        </p>
      )}
      <div
        className="network-stats-settings"
        css={sections !== 'media' ? {marginBottom: compactSettings ? 0 : '14px'} : undefined}
      >
        {sections !== 'media' && sections !== 'settings' && !connectionSummary && (isSelf || quality != null) && (
          <div className="quality">
            <span>{translateStatsLabel('Connectivity quality')}</span>
            <strong>
              <i css={{background: qualityColor}} />
              {translateStatsLabel(qualityLabel)}
            </strong>
          </div>
        )}
        {isSelf && sections !== 'media' && !connectionSummary && (
          <div css={{marginBottom: compactSettings ? 0 : '12px'}}>
            <label
              css={{
                display: 'flex',
                flexDirection: compactSettings ? 'row' : 'column',
                alignItems: compactSettings ? 'center' : 'stretch',
                justifyContent: 'space-between',
                gap: 8,
                minWidth: 0,
              }}
            >
              {translateStatsLabel('Update interval')}
              <span
                css={{
                  position: 'relative',
                  display: 'flex',
                  width: compactSettings ? 'auto' : '100%',
                  minWidth: 0,
                  flexShrink: compactSettings ? 0 : undefined,
                }}
              >
                <select
                  value={intervalSeconds}
                  disabled={isUndefined(shared?.onIntervalChange)}
                  css={{
                    appearance: 'none',
                    width: '100%',
                    minWidth: 0,
                    maxWidth: '100%',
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
                        error instanceof Error
                          ? error.message
                          : translateStatsLabel('Could not change the statistics interval.'),
                      );
                    }
                  }}
                >
                  {NETWORK_QUALITY_INTERVALS.map(interval => {
                    return (
                      <option key={interval} value={interval}>
                        {interval === 0
                          ? translateStatsLabel('Off')
                          : translate(interval === 1 ? 'videoCallStatsSecond' : 'videoCallStatsSeconds', {
                              count: interval,
                            })}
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
            <small>{translateStatsLabel('Applies to all participants.')}</small>
            {intervalError !== null && <p role="alert">{intervalError}</p>}
          </div>
        )}
      </div>
      {isSelf && sections !== 'media' && sections !== 'settings' && (
        <section aria-label={translateStatsLabel('Connection statistics')}>
          <StatRows
            rows={[
              ['Connected to', translateStatsLabel(connectedTo)],
              ['Route', route],
              ['Protocol', connection?.local_proto ?? connection?.protocol ?? '—'],
            ]}
          />
          <StatRows
            rows={[['Connection RTT', metric(sample?.rttMs ?? undefined, ' ms')]]}
            charts={
              !isOff
                ? {
                    'Connection RTT': (
                      <NetworkStatsChart
                        history={history}
                        now={now}
                        label={translateStatsLabel('Connection RTT')}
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
      {sections !== 'connection' && sections !== 'settings' && (
        <>
          <MediaStats
            label="Audio"
            tracks={sample?.audio ?? []}
            history={audioHistory}
            showCharts={!isOff}
            now={now}
            isMuted={isSelf && (isAudioMuted || sample?.audioMuted === true)}
          />
          <MediaStats
            label="Video"
            tracks={sample?.video ?? []}
            history={history}
            showCharts={!isOff}
            now={now}
            isScreensharing={isScreensharing}
          />
        </>
      )}
    </>
  );
  return (
    <section
      css={[
        networkStatsPanel,
        sections === 'settings' && {
          padding: '8px 16px 0',
          '& > .network-stats-settings': {marginBottom: 0},
          '& > .network-stats-settings > div': {marginBottom: 0},
        },
        sections === 'media' && {
          paddingTop: 8,
          '& > section:first-of-type': {marginTop: 0},
        },
        connectionSummary && {
          padding: '12px 16px 8px',
          '& > .network-stats-settings': {display: 'none'},
          '& > section': {marginTop: 0},
        },
      ]}
      aria-label={translate('videoCallStatsForParticipant', {name})}
    >
      {content}
    </section>
  );
};
