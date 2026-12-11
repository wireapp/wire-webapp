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

import {stringifyQualifiedId} from '../../core/util/qualifiedIdUtil';
import type {NetworkQualityInterval} from '../../repositories/calling/networkQualityInterval';
import type {
  ParticipantNetworkSample,
  NetworkAudioMetrics,
  NetworkVideoMetrics,
} from '../../repositories/calling/networkStats.types';
import {NETWORK_STATS_HISTORY_WINDOW_MS} from '../../repositories/calling/networkStatsHistory';
import type {NetworkStatsViewParticipant} from '../../repositories/calling/networkStatsSource';

type ReportSample = Omit<ParticipantNetworkSample, 'audio' | 'video'> & {
  audio: Pick<NetworkAudioMetrics, 'trackId' | 'bitrate' | 'jitter' | 'loss'>[];
  video: Pick<NetworkVideoMetrics, 'trackId' | 'bitrate' | 'jitter' | 'loss' | 'width' | 'height' | 'fps'>[];
};

export type CallNetworkStatsReport = {
  schemaVersion: number;
  generatedAt: string;
  intervalSeconds: NetworkQualityInterval;
  historyWindowMs: number;
  participants: {
    participantId: string;
    direction: 'outbound' | 'inbound';
    sample: ReportSample | null;
    history: {receivedAt: number; intervalSeconds: number; sample?: ReportSample}[];
  }[];
};
const jsonIndent = 2;

// Select only report metrics: raw AVS track objects can also contain user/client IDs.
const reportSample = (sample: ParticipantNetworkSample): ReportSample => {
  const connection = sample.connection;
  return {
    receivedAt: sample.receivedAt,
    quality: sample.quality,
    rttMs: sample.rttMs,
    peer: sample.peer,
    connection: isUndefined(connection)
      ? undefined
      : {
          candidate: connection.candidate,
          protocol: connection.protocol,
          local_proto: connection.local_proto,
          local_cand: connection.local_cand,
          remote_proto: connection.remote_proto,
          remote_cand: connection.remote_cand,
        },
    audio: sample.audio.map(({trackId, bitrate, jitter, loss}) => {
      return {trackId, bitrate, jitter, loss};
    }),
    video: sample.video.map(({trackId, bitrate, jitter, loss, width, height, fps}) => {
      return {trackId, bitrate, jitter, loss, width, height, fps};
    }),
  };
};

export const createCallNetworkStatsReport = ({
  participants,
  selfParticipant,
  intervalSeconds,
  now = Date.now(),
}: {
  participants: NetworkStatsViewParticipant[];
  selfParticipant: NetworkStatsViewParticipant;
  intervalSeconds: NetworkQualityInterval;
  now?: number;
}): CallNetworkStatsReport => {
  const cutoff = now - NETWORK_STATS_HISTORY_WINDOW_MS;
  return {
    schemaVersion: 2,
    generatedAt: new Date(now).toISOString(),
    intervalSeconds,
    historyWindowMs: NETWORK_STATS_HISTORY_WINDOW_MS,
    participants: [...new Set([selfParticipant, ...participants])].map(participant => {
      const sample = participant.networkStats();
      return {
        participantId: stringifyQualifiedId(participant.user.qualifiedId),
        direction: participant === selfParticipant ? 'outbound' : 'inbound',
        sample:
          !isUndefined(sample) && sample.receivedAt > cutoff && sample.receivedAt <= now ? reportSample(sample) : null,
        history: participant
          .networkStatsHistory()
          .filter(entry => {
            return entry.receivedAt > cutoff && entry.receivedAt <= now;
          })
          .map(entry => {
            return {
              receivedAt: entry.receivedAt,
              intervalSeconds: entry.intervalSeconds,
              ...(isUndefined(entry.sample) ? {} : {sample: reportSample(entry.sample)}),
            };
          }),
      };
    }),
  };
};

export const downloadCallNetworkStatsReport = (
  report: ReturnType<typeof createCallNetworkStatsReport>,
  download: (blob: Blob, filename: string, mimeType?: string) => unknown,
): void => {
  const contents = JSON.stringify(report, null, jsonIndent);
  const filename = `wire-network-statistics-${report.generatedAt.replace(/[:.]/g, '-')}.json`;
  download(new Blob([contents], {type: 'application/json'}), filename, 'application/json');
};
