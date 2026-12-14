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

import {beforeEach, describe, expect, it, vi} from 'vitest';
import {AudioPreference} from '../../apiClient/user/data/userPropertiesSetData';
import {difference} from 'underscore';

import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';

import {AudioPlayingType} from './audioPlayingType';
import {AudioRepository} from './audioRepository';
import {AudioType} from './audioType';

describe('AudioRepository', () => {
  const audioRepository = new AudioRepository();

  describe('init', () => {
    it('inits all the sounds with preload', () => {
      vi.spyOn(window, 'Audio').mockImplementation(function (): HTMLAudioElement {
        return {
          load: vi.fn(),
        } as unknown as HTMLAudioElement;
      });

      audioRepository.init();

      expect(window.Audio).toHaveBeenCalledTimes(Object.keys(AudioType).length);

      Object.values(audioRepository['audioElements']).forEach(audioElement => {
        expect(audioElement.load).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('play', () => {
    beforeEach(() => {
      vi.spyOn(window, 'Audio').mockImplementation(function (): HTMLAudioElement {
        return {
          load: vi.fn(),
          play: vi.fn(),
          paused: true,
        } as unknown as HTMLAudioElement;
      });
      audioRepository.init();
      audioRepository.setMutedState(NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
    });

    it('only plays muted allowed sounds when in muted state', () => {
      audioRepository.setAudioPreference(AudioPreference.NONE);
      audioRepository.setMutedState(NOTIFICATION_HANDLING_STATE.RECOVERY);
      const forcedSounds = AudioPlayingType.MUTED;

      const forcedPromises = forcedSounds.map(audioId => {
        return audioRepository.play(audioId).then(() => {
          expect(audioRepository['audioElements'][audioId].play).toHaveBeenCalledTimes(1);
        });
      });

      const ignoredSounds = difference(Object.values(AudioType), AudioPlayingType.MUTED);

      const ignoredPromises = ignoredSounds.map(audioId => {
        return audioRepository.play(audioId).then(() => {
          expect(audioRepository['audioElements'][audioId].play).not.toHaveBeenCalledTimes(1);
        });
      });

      return Promise.all(forcedPromises.concat(ignoredPromises));
    });

    it('plays the meeting start sound while the app catches up on events, unlike a message sound', async () => {
      audioRepository.setAudioPreference(AudioPreference.ALL);
      audioRepository.setMutedState(NOTIFICATION_HANDLING_STATE.STREAM);

      await audioRepository.play(AudioType.MEETING_START);
      await audioRepository.play(AudioType.NEW_MESSAGE);

      expect(audioRepository['audioElements'][AudioType.MEETING_START].play).toHaveBeenCalledTimes(1);
      expect(audioRepository['audioElements'][AudioType.NEW_MESSAGE].play).not.toHaveBeenCalled();
    });

    it('plays a sound at the requested volume, and at full volume by default', async () => {
      audioRepository.setAudioPreference(AudioPreference.ALL);

      await audioRepository.play(AudioType.MEETING_START, false, 0.5);
      expect(audioRepository['audioElements'][AudioType.MEETING_START].volume).toBe(0.5);

      await audioRepository.play(AudioType.MEETING_START);
      expect(audioRepository['audioElements'][AudioType.MEETING_START].volume).toBe(1);
    });

    it('plays the meeting start sound with Sound alerts set to Some, not to None', async () => {
      audioRepository.setAudioPreference(AudioPreference.SOME);
      await audioRepository.play(AudioType.MEETING_START);
      expect(audioRepository['audioElements'][AudioType.MEETING_START].play).toHaveBeenCalledTimes(1);

      audioRepository.setAudioPreference(AudioPreference.NONE);
      await audioRepository.play(AudioType.MEETING_START);
      expect(audioRepository['audioElements'][AudioType.MEETING_START].play).toHaveBeenCalledTimes(1);
    });

    it("only plays sounds allowed by user's preference (SOME)", () => {
      audioRepository.setAudioPreference(AudioPreference.SOME);
      const allowedSounds = AudioPlayingType.SOME;

      const allowedPromises = allowedSounds.map(audioId => {
        return audioRepository.play(audioId).then(() => {
          expect(audioRepository['audioElements'][audioId].play).toHaveBeenCalledTimes(1);
        });
      });

      const ignoredSounds = difference(Object.values(AudioType), AudioPlayingType.SOME);

      const ignoredPromises = ignoredSounds.map(audioId => {
        return audioRepository.play(audioId).then(() => {
          expect(audioRepository['audioElements'][audioId].play).not.toHaveBeenCalledTimes(1);
        });
      });

      return Promise.all(allowedPromises.concat(ignoredPromises));
    });

    it("ignores sounds that are not allowed by user's preferences", () => {
      audioRepository.setAudioPreference(AudioPreference.NONE);
      const sounds = difference(AudioPlayingType.SOME, AudioPlayingType.NONE);

      const testPromises = sounds.map(audioId => {
        return audioRepository.play(audioId).then(() => {
          expect(audioRepository['audioElements'][audioId].play).not.toHaveBeenCalled();
        });
      });

      return Promise.all(testPromises);
    });
  });
});
