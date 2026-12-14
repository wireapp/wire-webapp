/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {createClock, type Clock} from '@enormora/clock/clock';
import {isUndefined} from '@sindresorhus/is';
import ko, {computed, observable, pureComputed} from 'knockout';

import {VIDEO_STATE} from '@wireapp/avs';
import {AvsDebugger} from '@wireapp/avs-debugger';

import type {ParticipantNetworkSample} from './networkStats.types';
import {NetworkStatsHistory, NETWORK_STATS_HISTORY_WINDOW_MS} from './networkStatsHistory';

import {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {Logger} from '../../logger/logger';
import {getLogger} from '../../util/logger';
import {matchQualifiedIds} from '../../util/qualifiedId';
import {User} from '../entity/user/user';

const screenShareEndedDelayInMilliseconds = 1000;

export type UserId = string;
export type ClientId = string;

export class Participant {
  public readonly networkStats = observable<ParticipantNetworkSample | undefined>();
  private readonly statsHistory: NetworkStatsHistory;
  public readonly networkStatsHistory: NetworkStatsHistory['entries'];

  recordNetworkStats(sample: ParticipantNetworkSample, intervalSeconds: number): void {
    this.statsHistory.append(sample, intervalSeconds);
    this.networkStats(sample);
  }

  pauseNetworkStats(): void {
    this.statsHistory.pause();
    this.networkStats(undefined);
  }

  clearNetworkStats(): void {
    this.statsHistory.clear();
    this.networkStats(undefined);
  }
  // Video
  public readonly videoState = observable(VIDEO_STATE.STOPPED);
  // The (self-) participant hold everytime the original video and this will never change.
  public readonly videoStream = observable<MediaStream | undefined>();
  // In case of background changes effected we store this resulting media stream here.
  // The CallingRepository will decide if this stream is played. Because background changes are global app state changes!
  public readonly processedVideoStream = observable<{stream: MediaStream; release: () => void} | undefined>();
  public readonly hasActiveVideo: ko.PureComputed<boolean>;
  public readonly hasPausedVideo: ko.PureComputed<boolean>;
  public readonly sharesScreen: ko.PureComputed<boolean>;
  public readonly sharesCamera: ko.PureComputed<boolean>;
  public readonly isSwitchingVideoResolution = observable(false);
  public readonly startedScreenSharingAt = observable<number>(0);
  public readonly isActivelySpeaking = observable(false);
  public readonly isSendingVideo: ko.PureComputed<boolean>;
  public readonly isAudioEstablished = observable(false);
  private readonly logger: Logger;

  // Audio
  public readonly audioStream = observable<MediaStream | undefined>();
  public readonly isMuted = observable(false);
  public readonly handRaisedAt = observable<number | null>(null);

  constructor(
    public readonly user: User,
    public readonly clientId: ClientId,
    private readonly statsClock: Clock = createClock(),
  ) {
    this.statsHistory = new NetworkStatsHistory(() => {
      const latest = this.networkStats();
      const now = this.statsClock.currentUnixEpochMilliseconds;
      if (!isUndefined(latest) && latest.receivedAt <= now - NETWORK_STATS_HISTORY_WINDOW_MS) {
        this.networkStats(undefined);
      }
    }, this.statsClock);
    this.networkStatsHistory = this.statsHistory.entries;
    this.logger = getLogger('Participant');
    this.hasActiveVideo = pureComputed(() => {
      return (this.sharesCamera() || this.sharesScreen()) && this.videoStream() !== undefined;
    });
    this.sharesScreen = pureComputed(() => {
      return this.videoState() === VIDEO_STATE.SCREENSHARE;
    });
    this.sharesCamera = pureComputed(() => {
      return [VIDEO_STATE.STARTED, VIDEO_STATE.PAUSED].includes(this.videoState());
    });
    this.hasPausedVideo = pureComputed(() => {
      return this.videoState() === VIDEO_STATE.PAUSED;
    });
    this.isSendingVideo = pureComputed(() => {
      return this.videoState() !== VIDEO_STATE.STOPPED;
    });
    this.isSwitchingVideoResolution(false);

    computed(() => {
      const stream = this.videoStream();
      if (stream !== undefined && stream.getVideoTracks().length > 0) {
        if (AvsDebugger.hasTrack(this.user.id)) {
          AvsDebugger.removeTrack(this.user.id);
        }
        AvsDebugger.addTrack(this.user.id, this.user.name(), stream.getVideoTracks()[0], this.sharesScreen());
      }
    });
  }

  public releaseProcessedVideoStream(): void {
    this.logger.info('Stop the current background effect!');
    this.processedVideoStream()?.release();
    this.processedVideoStream(undefined);
  }

  readonly doesMatchIds = (userId: QualifiedId, clientId: ClientId): boolean => {
    return matchQualifiedIds(userId, this.user.qualifiedId) && clientId === this.clientId;
  };

  setAudioStream(audioStream: MediaStream, stopTracks: boolean): void {
    this.releaseStream(this.audioStream(), stopTracks);
    this.audioStream(audioStream);
  }

  setVideoStream(videoStream: MediaStream, stopTracks: boolean): void {
    this.releaseProcessedVideoStream();
    this.releaseStream(this.videoStream(), stopTracks);
    this.videoStream(videoStream);
  }

  updateMediaStream(newStream: MediaStream, stopTracks: boolean): MediaStream {
    if (newStream.getVideoTracks().length > 0) {
      this.setVideoStream(new MediaStream(newStream.getVideoTracks()), stopTracks);
    }
    if (newStream.getAudioTracks().length > 0) {
      this.setAudioStream(new MediaStream(newStream.getAudioTracks()), stopTracks);
    }
    return this.getMediaStream();
  }

  getMediaStream(): MediaStream {
    const audioTracks: MediaStreamTrack[] = this.audioStream()?.getTracks() ?? [];
    const videoTracks: MediaStreamTrack[] =
      this.processedVideoStream()?.stream.getTracks() ?? this.videoStream()?.getTracks() ?? [];
    return new MediaStream(audioTracks.concat(videoTracks));
  }

  releaseVideoStream(stopTracks: boolean): void {
    this.releaseStream(this.videoStream(), stopTracks);
    this.releaseProcessedVideoStream();
    this.videoStream(undefined);
  }

  releaseAudioStream(): void {
    this.releaseStream(this.audioStream(), true);
    this.audioStream(undefined);
  }

  releaseMediaStream(stopTracks: boolean): void {
    this.clearNetworkStats();
    this.releaseVideoStream(stopTracks);
    this.releaseAudioStream();
  }

  setTemporarilyVideoScreenOff(): void {
    // This is a temporary solution. The SFT does not send a response when a track change has occurred.
    // To prevent the wrong video from being briefly displayed, we introduce a timeout here.
    this.isSwitchingVideoResolution(true);
    window.setTimeout(() => {
      this.isSwitchingVideoResolution(false);
    }, screenShareEndedDelayInMilliseconds);
  }

  private releaseStream(mediaStream: MediaStream | undefined, stopTracks: boolean): void {
    if (mediaStream === undefined) {
      return;
    }

    mediaStream.getTracks().forEach(track => {
      if (stopTracks) {
        track.stop();
      }
      mediaStream.removeTrack(track);
      if (track.kind == 'video' && AvsDebugger.hasTrack(this.user.id)) {
        AvsDebugger.removeTrack(this.user.id);
      }
    });
  }
}
