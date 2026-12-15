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

import {stabilizedReceivedMediaQuality} from '../../repositories/calling/networkQualityRating';
import type {ParticipantNetworkSample} from '../../repositories/calling/networkStats.types';
import type {NetworkStatsHistoryEntry} from '../../repositories/calling/networkStatsHistory';
import {SignalStrengthIcon, SIGNAL_STRENGTH_LEVELS} from '../../uiKit/dataDisplay/icon/signalStrengthIcon';

export const NetworkStatsSignal = ({
  sample,
  history = [],
}: {
  sample?: ParticipantNetworkSample;
  history?: NetworkStatsHistoryEntry[];
}): ReactNode => {
  const {intervalSeconds, connectionQualityEnabled = false} = useNetworkStatsSettings();
  let quality = stabilizedReceivedMediaQuality(sample, history, intervalSeconds);
  if (intervalSeconds === 0) {
    quality = 'unknown';
  }
  if (!connectionQualityEnabled) {
    quality = 'good';
  }
  const states = {
    good: {label: translateStatsLabel('Good'), level: SIGNAL_STRENGTH_LEVELS.high, color: '#27883e'},
    fair: {label: translateStatsLabel('Fair'), level: SIGNAL_STRENGTH_LEVELS.medium, color: '#b56a12'},
    poor: {label: translateStatsLabel('Poor'), level: SIGNAL_STRENGTH_LEVELS.low, color: '#c62828'},
    unknown: {label: translateStatsLabel('Unknown'), level: SIGNAL_STRENGTH_LEVELS.none, color: 'var(--gray-60)'},
  };
  const {level, color} = states[quality];
  const label = connectionQualityEnabled && intervalSeconds === 0 ? translateStatsLabel('Off') : states[quality].label;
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
