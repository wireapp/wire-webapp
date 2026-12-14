/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {noop} from 'noop-esm';

import {AudioPlayingType} from './audioPlayingType';
import {AudioType} from './audioType';

import {AudioPreference, WebappProperties} from '../../apiClient/user/data/userPropertiesSetData';
import type {Logger} from '../../logger/logger';
import {getLogger} from '../../util/logger';
import {WebAppEvents} from '../../webAppEvents';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {mediaDevicesStore} from '../media/useMediaDevicesStore';

/* eslint-disable @typescript-eslint/no-magic-numbers -- Playback outcomes define their existing numeric values inline. */
enum AUDIO_PLAY_PERMISSION {
  ALLOWED = 0,
  DISALLOWED_BY_MUTE_STATE = 3,
  DISALLOWED_BY_PREFERENCES = 2,
}
/* eslint-enable @typescript-eslint/no-magic-numbers */

/**
 * Driven by the clock, not by incoming events, so the mute while the app catches up on events does not
 * apply: a meeting starting during a reconnect still sounds.
 */
const soundsIgnoringMuteState: ReadonlySet<AudioType> = new Set([AudioType.MEETING_START]);

export class AudioRepository {
  private readonly logger: Logger;
  private readonly audioElements: Record<string, HTMLAudioElement>;
  private audioPreference: AudioPreference = AudioPreference.ALL;
  private muted: boolean;

  constructor() {
    this.logger = getLogger('AudioRepository');
    this.audioElements = {};
    this.muted = true;
    this.subscribeToEvents();
  }

  private canPlaySound(audioId: AudioType): AUDIO_PLAY_PERMISSION {
    if (this.muted && !AudioPlayingType.MUTED.includes(audioId) && !soundsIgnoringMuteState.has(audioId)) {
      return AUDIO_PLAY_PERMISSION.DISALLOWED_BY_MUTE_STATE;
    }

    const preferenceIsNone = this.audioPreference === AudioPreference.NONE;
    if (preferenceIsNone && !AudioPlayingType.NONE.includes(audioId)) {
      return AUDIO_PLAY_PERMISSION.DISALLOWED_BY_PREFERENCES;
    }

    const preferenceIsSome = this.audioPreference === AudioPreference.SOME;
    if (preferenceIsSome && !AudioPlayingType.SOME.includes(audioId)) {
      return AUDIO_PLAY_PERMISSION.DISALLOWED_BY_PREFERENCES;
    }

    return AUDIO_PLAY_PERMISSION.ALLOWED;
  }

  private createAudioElement(sourcePath: string): HTMLAudioElement {
    const audioElement = new Audio();
    audioElement.preload = 'auto';
    // preload element
    audioElement.load();
    audioElement.src = sourcePath;
    return audioElement;
  }

  private updateSinkIds(): void {
    const currentOutputDevice = mediaDevicesStore.getState().audio.output.activeId;
    if (!isNonEmptyString(currentOutputDevice)) {
      return;
    }
    Object.values(this.audioElements).forEach(element => {
      element.setSinkId?.(currentOutputDevice).catch((error: unknown) => {
        this.logger.warn('Failed to set audio output device', {error, currentOutputDevice});
      });
    });
  }

  private getSoundById(audioId: AudioType): HTMLAudioElement {
    return this.audioElements[audioId];
  }

  private initSounds(): void {
    const audioElementsWrapper = document.getElementById('audio-elements');
    Object.values(AudioType).forEach(audioId => {
      this.audioElements[audioId] = this.createAudioElement(`./audio/${audioId}.mp3`);
      audioElementsWrapper?.appendChild(this.audioElements[audioId]);
    });
  }

  private stopAll(): void {
    Object.keys(this.audioElements).forEach((audioId: AudioType) => {
      this.stop(audioId);
    });
  }

  private subscribeToEvents(): void {
    amplify.subscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, this.setMutedState);
    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATED, this.updatedProperties);
    amplify.subscribe(WebAppEvents.PROPERTIES.UPDATE.SOUND_ALERTS, this.setAudioPreference);

    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', noop);
      navigator.mediaSession.setActionHandler('pause', noop);
    }
  }

  init(): void {
    this.initSounds();
    this.updateSinkIds();
  }

  loop(audioId: AudioType): Promise<void> {
    return this.play(audioId, true);
  }

  private async playAudio(audioElement: HTMLAudioElement, playInLoop: boolean, volume: number): Promise<void> {
    if (!audioElement.paused) {
      // element already playing, nothing to do
      return;
    }

    audioElement.loop = playInLoop;
    audioElement.volume = volume;

    if (audioElement.currentTime !== 0) {
      audioElement.currentTime = 0;
    }

    return audioElement.play();
  }

  /** Plays a sound allowed by the mute state and the Sound alerts preference, at a volume from 0 to 1. */
  async play(audioId: AudioType, playInLoop: boolean = false, volume: number = 1): Promise<void> {
    this.updateSinkIds();
    const audioElement = this.getSoundById(audioId);
    if (isUndefined(audioElement)) {
      this.logger.error(`Failed to play '${audioId}': sound not found`);
      return;
    }

    switch (this.canPlaySound(audioId)) {
      case AUDIO_PLAY_PERMISSION.ALLOWED:
        try {
          await this.playAudio(audioElement, playInLoop, volume);
          this.logger.info(`Playing sound '${audioId}' (loop: '${playInLoop}')`);
        } catch (error: unknown) {
          if (error instanceof Error) {
            this.logger.error(`Failed to play sound '${audioId}': ${error.message}`);
          }
          throw error;
        }
        break;

      case AUDIO_PLAY_PERMISSION.DISALLOWED_BY_MUTE_STATE:
        this.logger.debug(`Playing '${audioId}' was disallowed by mute state`);
        break;

      case AUDIO_PLAY_PERMISSION.DISALLOWED_BY_PREFERENCES:
        this.logger.debug(`Playing '${audioId}' was disallowed because of user's preferences`);
        break;
    }
  }

  readonly setAudioPreference = (audioPreference: AudioPreference): void => {
    this.audioPreference = audioPreference;
    if (audioPreference === AudioPreference.NONE) {
      this.stopAll();
    }
  };

  readonly setMutedState = (handlingNotifications: NOTIFICATION_HANDLING_STATE): void => {
    const updatedMutedState = handlingNotifications !== NOTIFICATION_HANDLING_STATE.WEB_SOCKET;

    const isStateChange = this.muted !== updatedMutedState;
    if (isStateChange) {
      this.muted = updatedMutedState;
      this.logger.debug(`Set muted state to '${this.muted}'`);
    }
  };

  stop(audioId: AudioType): void {
    const audioElement = this.getSoundById(audioId);
    if (!audioElement?.paused) {
      // This log is used by QA
      this.logger.info(`Stopping sound '${audioId}'`);
      audioElement.pause();
      audioElement.load();
    }
  }

  readonly updatedProperties = (properties: WebappProperties): void => {
    this.setAudioPreference(properties.settings.sound.alerts);
  };
}
