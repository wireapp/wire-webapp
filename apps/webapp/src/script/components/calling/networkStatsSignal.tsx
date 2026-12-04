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

import {translateStatsLabel, useNetworkStatsSettings} from './participantNetworkStats';

import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import {SignalStrengthIcon, SIGNAL_STRENGTH_LEVELS} from '../../uiKit/dataDisplay/icon/signalStrengthIcon';
import {translate} from '../../util/localizerUtil/translate';

// UI assessment of received media, not the remote participant's overall connection.
const weakLossPercent = 3;
const weakJitterMs = 30;

export const receivedMediaQuality = (sample?: ParticipantNetworkSample): 'good' | 'weak' | 'unknown' => {
  const tracks = [...(sample?.audio ?? []), ...(sample?.video ?? [])].filter(track => {
    return typeof track.bitrate === 'number' && Number.isFinite(track.bitrate) && track.bitrate > 0;
  });
  const measured = tracks.filter(track => {
    return (
      typeof track.loss === 'number' &&
      Number.isFinite(track.loss) &&
      track.loss >= 0 &&
      typeof track.jitter === 'number' &&
      Number.isFinite(track.jitter) &&
      track.jitter >= 0
    );
  });
  if (
    tracks.some(track => {
      return (
        (Number.isFinite(track.loss) && track.loss >= weakLossPercent) ||
        (Number.isFinite(track.jitter) && track.jitter >= weakJitterMs)
      );
    })
  ) {
    return 'weak';
  }
  return tracks.length > 0 && measured.length === tracks.length ? 'good' : 'unknown';
};

export const NetworkStatsSignal = ({sample}: {sample?: ParticipantNetworkSample}): ReactNode => {
  const {intervalSeconds} = useNetworkStatsSettings();
  let quality = receivedMediaQuality(sample);
  if (intervalSeconds === 0) {
    quality = 'unknown';
  }
  const states = {
    good: {label: translateStatsLabel('Good'), level: SIGNAL_STRENGTH_LEVELS.high, color: '#27883e'},
    weak: {label: translate('videoCallStatsWeakConnection'), level: SIGNAL_STRENGTH_LEVELS.low, color: '#b56a12'},
    unknown: {label: translateStatsLabel('Unknown'), level: SIGNAL_STRENGTH_LEVELS.none, color: 'var(--gray-60)'},
  };
  const {level, color} = states[quality];
  const label = intervalSeconds === 0 ? translateStatsLabel('Off') : states[quality].label;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      css={{display: 'inline-flex', alignSelf: 'center', marginLeft: 6, flexShrink: 0, color}}
    >
      <SignalStrengthIcon width={16} height={16} level={level} />
    </span>
  );
};
