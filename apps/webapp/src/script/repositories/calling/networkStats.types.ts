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

import type {AudioMetrics, VideoMetrics, NetworkQualityInfo} from './calling.schema';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';

export type NetworkAudioMetrics = AudioMetrics & {trackId?: string};
export type NetworkVideoMetrics = VideoMetrics & {trackId?: string};

export type ParticipantNetworkSample = {
  /** Local microphone state when this outgoing sample was collected. */
  audioMuted?: boolean;
  receivedAt: number;
  quality: number | null;
  rttMs: number | null;
  connection?: NetworkQualityInfo['connection'];
  peer?: NetworkQualityInfo['peer'];
  audio: NetworkAudioMetrics[];
  video: NetworkVideoMetrics[];
};

/** Minimal participant capabilities needed to assign AVS samples, without importing call models. */
export type NetworkStatsParticipant = {
  user: {qualifiedId: QualifiedId};
  clientId: string;
  audioStream: () => Pick<MediaStream, 'getTracks'> | undefined;
  videoStream: () => Pick<MediaStream, 'getTracks'> | undefined;
  recordNetworkStats: (sample: ParticipantNetworkSample, intervalSeconds: number) => void;
};

export type NetworkStatsCall = {
  getSelfParticipant: () => NetworkStatsParticipant;
  participants: () => NetworkStatsParticipant[];
};
