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

import {NetworkStatsSignal} from './networkStatsSignal';
import {formatNetworkBitrate, translateStatsLabel, useNetworkStatsSettings} from './participantNetworkStats';

import {DEFAULT_NETWORK_QUALITY_INTERVAL} from '../../repositories/calling/networkQualityInterval';
import {getQualityTone, stabilizedReceivedMetricTone} from '../../repositories/calling/networkQualityRating';
import type {NetworkStatsViewParticipant} from '../../repositories/calling/networkStatsSource';
import {useKoSubscribableChildren} from '../../util/componentUtil';

const decimalPlaces = 2;
const warningColors = {warning: '#ffd152', bad: '#ff6b6b'};

/** Compact receive-only summary. RTT is a local connection metric and is deliberately excluded. */
export const ReceivedNetworkStats = ({participant}: {participant: NetworkStatsViewParticipant}): ReactNode => {
  const {networkStats, networkStatsHistory} = useKoSubscribableChildren(participant, [
    'networkStats',
    'networkStatsHistory',
  ]);
  const {intervalSeconds = DEFAULT_NETWORK_QUALITY_INTERVAL} = useNetworkStatsSettings();
  const tracks = intervalSeconds === 0 ? [] : [...(networkStats?.audio ?? []), ...(networkStats?.video ?? [])];
  const validTracks = tracks.filter(track => {
    return Number.isFinite(track.bitrate) && track.bitrate >= 0;
  });
  const activeTracks = validTracks.filter(track => {
    return track.bitrate > 0;
  });
  const totalBitrate =
    validTracks.length === 0
      ? undefined
      : validTracks.reduce((sum, track) => {
          return sum + track.bitrate;
        }, 0);
  const bitrateLabel = intervalSeconds === 0 ? translateStatsLabel('Off') : formatNetworkBitrate(totalBitrate);
  const warnings = (
    [
      ['jitter', 'Jitter', 'ms'],
      ['loss', 'Packet loss', '%'],
    ] as const
  ).flatMap(([metric, label, unit]) => {
    const values = activeTracks
      .map(track => {
        return track[metric];
      })
      .filter(value => {
        return Number.isFinite(value) && value >= 0;
      });
    if (values.length === 0) {
      return [];
    }
    const value = Math.max(...values);
    const tone = getQualityTone(metric === 'loss' ? 'packetLoss' : 'jitter', value);
    const stableTone = stabilizedReceivedMetricTone(metric, networkStats, networkStatsHistory, intervalSeconds);
    if (tone !== stableTone || (tone !== 'warning' && tone !== 'bad')) {
      return [];
    }
    return [
      {
        metric,
        tone,
        text: `${Number(value.toFixed(decimalPlaces))}${unit === '%' ? '' : ' '}${unit} ${translateStatsLabel(label)}`,
      },
    ];
  });
  const title = [
    bitrateLabel,
    ...warnings.map(warning => {
      return warning.text;
    }),
  ].join(' · ');
  return (
    <>
      <NetworkStatsSignal sample={networkStats} history={networkStatsHistory} />
      <span title={title} css={{minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
        {bitrateLabel}
        {warnings.map(warning => {
          return (
            <span key={warning.metric} css={{color: warningColors[warning.tone]}}>
              {' '}
              · {warning.text}
            </span>
          );
        })}
      </span>
    </>
  );
};
