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

import type {NetworkQualityInfo, TrackSource} from './calling.schema';
import {DEFAULT_NETWORK_QUALITY_INTERVAL} from './networkQualityInterval';
import type {NetworkStatsCall, NetworkStatsParticipant, ParticipantNetworkSample} from './networkStats.types';

import {matchQualifiedIds} from '../../util/qualifiedId';

const matchesUser = (participant: NetworkStatsParticipant, serializedId: string): boolean => {
  const [id, domain = ''] = serializedId.split('@');
  return matchQualifiedIds(participant.user.qualifiedId, {id, domain});
};

/** Use explicit AVS identity first. Unlabelled SFT tracks must never be assigned to an arbitrary user. */
const findTrackParticipant = (
  participants: NetworkStatsParticipant[],
  source: TrackSource,
  fallback?: NetworkStatsParticipant,
): NetworkStatsParticipant | undefined => {
  const candidates = participants.filter(participant => {
    return (
      (source.userId === null || source.userId === '' || matchesUser(participant, source.userId)) &&
      (source.clientId === null || source.clientId === '' || participant.clientId === source.clientId)
    );
  });
  if (source.userId !== null && source.userId !== '' && source.clientId !== null && source.clientId !== '') {
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  const byTrack = candidates.filter(participant => {
    return [participant.audioStream(), participant.videoStream()].some(stream => {
      return (
        stream?.getTracks().some(track => {
          return track.id === source.trackId;
        }) ?? false
      );
    });
  });
  if (byTrack.length === 1) {
    return byTrack[0];
  }
  if (source.userId !== null && source.userId !== '' && candidates.length === 1) {
    return candidates[0];
  }
  return !isUndefined(fallback) && candidates.includes(fallback) ? fallback : undefined;
};

export const updateParticipantNetworkStats = (
  call: NetworkStatsCall,
  info: NetworkQualityInfo,
  callbackUserId: string,
  callbackClientId: string,
  receivedAt: number,
  intervalSeconds = DEFAULT_NETWORK_QUALITY_INTERVAL,
  isSelfAudioMuted = false,
): void => {
  if (isUndefined(info.tx) || isUndefined(info.rx)) {
    return;
  }
  const self = call.getSelfParticipant();
  const quality = info.quality === 0 ? null : info.quality;
  const rttMs = !isUndefined(info.rtt) && info.rtt > 0 ? info.rtt : null;
  self.recordNetworkStats(
    {
      receivedAt,
      quality,
      rttMs,
      connection: info.connection,
      peer: info.peer,
      audio: [info.tx.audio],
      ...(isSelfAudioMuted && {audioMuted: true}),
      video: [info.tx.video],
    },
    intervalSeconds,
  );

  const peers = call.participants().filter(participant => {
    return participant !== self;
  });
  const endpoint =
    info.peer === 'User'
      ? peers.find(participant => {
          return matchesUser(participant, callbackUserId) && participant.clientId === callbackClientId;
        })
      : undefined;
  const samples = new Map<NetworkStatsParticipant, ParticipantNetworkSample>();
  // An SFT sample is a full RX snapshot; clear streams that disappeared. A P2P sample only updates its endpoint.
  let snapshotParticipants: NetworkStatsParticipant[] = [];
  if (info.peer === 'Server') {
    snapshotParticipants = peers;
  } else if (!isUndefined(endpoint)) {
    snapshotParticipants = [endpoint];
  }
  for (const participant of snapshotParticipants) {
    samples.set(participant, {
      receivedAt,
      quality: endpoint === participant ? quality : null,
      rttMs: endpoint === participant ? rttMs : null,
      audio: [],
      video: [],
    });
  }
  const getSample = (participant: NetworkStatsParticipant): ParticipantNetworkSample => {
    let sample = samples.get(participant);
    if (isUndefined(sample)) {
      sample = {receivedAt, quality: null, rttMs: null, audio: [], video: []};
      samples.set(participant, sample);
    }
    return sample;
  };
  for (const audio of info.rx.audio) {
    const participant = findTrackParticipant(peers, audio, endpoint);
    if (!isUndefined(participant)) {
      getSample(participant).audio.push(audio);
    }
  }
  for (const video of info.rx.video) {
    const participant = findTrackParticipant(peers, video, endpoint);
    if (!isUndefined(participant)) {
      getSample(participant).video.push(video);
    }
  }
  samples.forEach((sample, participant) => {
    participant.recordNetworkStats(sample, intervalSeconds);
  });
};
