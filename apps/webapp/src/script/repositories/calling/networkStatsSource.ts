/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import type {Observable, PureComputed} from 'knockout';

import type {ParticipantNetworkSample} from './networkStats.types';
import type {NetworkStatsHistoryEntry} from './networkStatsHistory';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';

/** Read-only capabilities consumed by the statistics UI, independent of the call/user models. */
export interface NetworkStatsViewParticipant {
  user: {id: string; qualifiedId: QualifiedId; name: Observable<string>; isMe: boolean};
  clientId: string;
  networkStats: Observable<ParticipantNetworkSample | undefined>;
  networkStatsHistory: Observable<NetworkStatsHistoryEntry[]>;
  sharesScreen: PureComputed<boolean>;
  sharesCamera: PureComputed<boolean>;
  isAudioEstablished: Observable<boolean>;
  isMuted: Observable<boolean>;
}

/** Keep self first, then active screen, video and audio, alphabetically within each group. */
export const compareStatsParticipants = (
  first: NetworkStatsViewParticipant,
  second: NetworkStatsViewParticipant,
): number => {
  const selfRank = -1;
  const screenRank = 0;
  const videoRank = 1;
  const audioRank = 2;
  const otherRank = 3;
  const rank = (participant: NetworkStatsViewParticipant): number => {
    if (participant.user.isMe) {
      return selfRank;
    }
    if (participant.sharesScreen()) {
      return screenRank;
    }
    if (participant.sharesCamera()) {
      return videoRank;
    }
    if (participant.isAudioEstablished() && !participant.isMuted()) {
      return audioRank;
    }
    return otherRank;
  };
  const difference = rank(first) - rank(second);
  if (difference !== 0) {
    return difference;
  }
  return first.user.name().localeCompare(second.user.name(), undefined, {sensitivity: 'base'});
};
