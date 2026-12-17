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

/** @vitest-environment jsdom */

import '../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {User} from '../entity/user/user';
import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {defaultAudioOutputId, mediaDevicesStore} from './useMediaDevicesStore';
import {UserState} from '../user/userState';
import {createUuid} from '../../util/uuid';

import {MediaConstraintsHandler, ScreensharingMethods} from './mediaConstraintsHandler';
import {VIDEO_QUALITY_MODE} from './videoQualityMode';
import {translateForTest} from '../../util/test/translateForTest';

interface SelectedDeviceId {
  exact?: string;
}

interface ExtendedMediaTrackConstraints extends MediaTrackConstraints {
  audio: {
    autoGainControl?: boolean;
    deviceId?: SelectedDeviceId;
    echoCancellation?: boolean;
    noiseSuppression?: boolean;
  };
  video: {
    facingMode?: string;
    deviceId?: SelectedDeviceId;
    frameRate?: ConstrainDouble;
    height?: ConstrainULong;
    resizeMode?: string;
    width?: ConstrainULong;
  };
}

interface CreateAvailableDevicesParams {
  audio?: string;
  video?: string;
  screen?: string;
}

describe('MediaConstraintsHandler', () => {
  afterEach(vi.restoreAllMocks);

  const createAvailableDevices = async ({
    audio = 'mic',
    video = 'camera1',
    screen = 'screen1',
  }: CreateAvailableDevicesParams = {}): Promise<void> => {
    mediaDevicesStore.setState({
      audio: {
        input: {devices: [], supported: false, activeId: audio, preferredId: audio},
        output: {devices: [], supported: false, activeId: defaultAudioOutputId, preferredId: defaultAudioOutputId},
      },
      video: {
        input: {devices: [], activeId: video, preferredId: video, supported: false},
      },
      screen: {
        input: {devices: [], activeId: screen, supported: false},
      },
    });
  };

  const resetStore = (): void => {
    const state = mediaDevicesStore.getState();
    state.resetDevices();
    state.resetSelections();
    state.resetSupport();
    createAvailableDevices();
  };

  const createConstraintsHandler = (selfUserId = createUuid()): MediaConstraintsHandler => {
    const userState = {
      self: () => {
        return new User(selfUserId, '', translateForTest);
      },
    };
    return new MediaConstraintsHandler(userState as UserState);
  };

  const defaultId = MediaConstraintsHandler.CONFIG.DEFAULT_DEVICE_ID;

  beforeEach(() => {
    resetStore();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('getMediaStreamConstraints', () => {
    it('returns devices id constraints if current devices are defined', () => {
      createAvailableDevices();

      const constraintsHandler = createConstraintsHandler();
      const constraints = constraintsHandler.getMediaStreamConstraints(
        true,
        true,
        false,
      ) as ExtendedMediaTrackConstraints;

      assertNotNullOrUndefined(constraints.audio.deviceId);
      assertNotNullOrUndefined(constraints.video.deviceId);
      expect(constraints.audio.deviceId.exact).toBe('mic');
      expect(constraints.video.deviceId.exact).toBe('camera1');
    });

    it('returns default constraints when current devices are not defined', () => {
      const defaultId = MediaConstraintsHandler.CONFIG.DEFAULT_DEVICE_ID;
      createAvailableDevices({audio: defaultId, video: defaultId});

      const constraintsHandler = createConstraintsHandler();
      const constraints = constraintsHandler.getMediaStreamConstraints(
        true,
        true,
        false,
      ) as ExtendedMediaTrackConstraints;

      expect(constraints.audio.deviceId).toBeUndefined();
      expect(constraints.audio).toEqual({
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
      });
      expect(constraints.video.deviceId).toBeUndefined();
      expect(constraints.video).toEqual(
        expect.objectContaining({
          frameRate: {ideal: expect.any(Number)},
          height: {ideal: expect.any(Number)},
          width: {ideal: expect.any(Number)},
          resizeMode: 'none',
        }),
      );
    });

    describe('Audio Constraints', () => {
      it('uses enhanced audio constraints when no AGC preference is stored', () => {
        createAvailableDevices({audio: defaultId});
        const constraintsHandler = createConstraintsHandler();

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        });
      });

      it('respects a stored disabled AGC preference', () => {
        createAvailableDevices({audio: defaultId});
        const selfUserId = createUuid();
        const constraintsHandler = createConstraintsHandler(selfUserId);
        localStorage.setItem(`agc_enabled_${selfUserId}`, 'false');

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: false,
          echoCancellation: true,
          noiseSuppression: true,
        });
      });

      it('respects a stored enabled AGC preference', () => {
        createAvailableDevices({audio: defaultId});
        const selfUserId = createUuid();
        const constraintsHandler = createConstraintsHandler(selfUserId);
        localStorage.setItem(`agc_enabled_${selfUserId}`, 'true');

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        });
      });

      it('treats a stored non-boolean AGC preference as missing', () => {
        createAvailableDevices({audio: defaultId});
        const selfUserId = createUuid();
        const constraintsHandler = createConstraintsHandler(selfUserId);
        localStorage.setItem(`agc_enabled_${selfUserId}`, '"not-a-boolean"');

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        });
      });

      it('treats a malformed stored AGC preference as missing', () => {
        createAvailableDevices({audio: defaultId});
        const selfUserId = createUuid();
        const constraintsHandler = createConstraintsHandler(selfUserId);
        localStorage.setItem(`agc_enabled_${selfUserId}`, 'not-json');

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
        });
      });

      it('should apply the AGC preference from storage to the audio constraints', () => {
        const selfUserId = createUuid();
        const constraintsHandler = createConstraintsHandler(selfUserId);

        localStorage.setItem(`agc_enabled_${selfUserId}`, 'true');

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio.autoGainControl).toBe(true);
      });

      it('should include exact deviceId when a specific audio device is selected', () => {
        createAvailableDevices({audio: 'specific-mic-id'});
        const constraintsHandler = createConstraintsHandler();

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        assertNotNullOrUndefined(constraints.audio.deviceId);
        expect(constraints.audio.deviceId.exact).toBe('specific-mic-id');
      });

      it('keeps exact deviceId with enhanced audio constraints', () => {
        createAvailableDevices({audio: 'specific-mic-id'});
        const constraintsHandler = createConstraintsHandler();

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio).toEqual({
          autoGainControl: true,
          echoCancellation: true,
          noiseSuppression: true,
          deviceId: {exact: 'specific-mic-id'},
        });
      });

      it('should NOT include deviceId when the default audio device is selected', () => {
        createAvailableDevices({audio: defaultId});
        const constraintsHandler = createConstraintsHandler();

        const constraints = constraintsHandler.getMediaStreamConstraints(true, false) as ExtendedMediaTrackConstraints;

        expect(constraints.audio.deviceId).toBeUndefined();
      });
    });

    describe('Video Constraints', () => {
      it('uses the one-to-one video constraints by default', () => {
        createAvailableDevices({video: defaultId});
        const constraintsHandler = createConstraintsHandler();
        const oneToOneVideoConstraints =
          MediaConstraintsHandler.CONFIG.CONSTRAINTS.VIDEO[VIDEO_QUALITY_MODE.ONE_TO_ONE];

        const constraints = constraintsHandler.getMediaStreamConstraints(
          false,
          true,
          false,
        ) as ExtendedMediaTrackConstraints;

        expect(constraints.video).toEqual({
          ...oneToOneVideoConstraints,
          facingMode: MediaConstraintsHandler.CONFIG.CONSTRAINTS.VIDEO.PREFERRED_FACING_MODE,
        });
      });

      it('keeps group video constraints unchanged', () => {
        createAvailableDevices({video: defaultId});
        const constraintsHandler = createConstraintsHandler();
        const groupVideoConstraints = MediaConstraintsHandler.CONFIG.CONSTRAINTS.VIDEO[VIDEO_QUALITY_MODE.GROUP];

        const constraints = constraintsHandler.getMediaStreamConstraints(
          false,
          true,
          true,
        ) as ExtendedMediaTrackConstraints;

        expect(constraints.video).toEqual({
          ...groupVideoConstraints,
          facingMode: MediaConstraintsHandler.CONFIG.CONSTRAINTS.VIDEO.PREFERRED_FACING_MODE,
        });
      });

      it('should apply facingMode: user ONLY when no specific video device is selected', () => {
        createAvailableDevices({video: defaultId});
        const constraintsHandler = createConstraintsHandler();
        const preferredFacing = MediaConstraintsHandler.CONFIG.CONSTRAINTS.VIDEO.PREFERRED_FACING_MODE;

        const constraints = constraintsHandler.getMediaStreamConstraints(false, true) as ExtendedMediaTrackConstraints;

        expect(constraints.video.facingMode).toBe(preferredFacing);
        expect(constraints.video.deviceId).toBeUndefined();
      });

      it('should apply exact deviceId and OMIT facingMode when a specific video device is selected', () => {
        createAvailableDevices({video: 'webcam-123'});
        const constraintsHandler = createConstraintsHandler();

        const constraints = constraintsHandler.getMediaStreamConstraints(false, true) as ExtendedMediaTrackConstraints;

        assertNotNullOrUndefined(constraints.video.deviceId);
        expect(constraints.video.deviceId.exact).toBe('webcam-123');
        expect(constraints.video.facingMode).toBeUndefined();
      });
    });
  });

  describe('getScreenStreamConstraints', () => {
    it('returns constraints to get the screen stream if browser supports getDisplayMedia', () => {
      const constraintsHandler = createConstraintsHandler();

      const constraints: MediaStreamConstraints | undefined = constraintsHandler.getScreenStreamConstraints(
        ScreensharingMethods.DISPLAY_MEDIA,
      );

      expect(constraints?.audio).toBe(false);
      expect((constraints?.video as MediaTrackConstraints).height).toBeUndefined();
      expect((constraints?.video as MediaTrackConstraints).frameRate).toEqual(expect.any(Number));
    });

    it('returns constraints to get the screen stream if browser uses desktopCapturer in one to one call', () => {
      createAvailableDevices({screen: 'screen2'});
      const constraintsHandler = createConstraintsHandler();

      const constraints: MediaStreamConstraints | undefined = constraintsHandler.getScreenStreamConstraints(
        ScreensharingMethods.DESKTOP_CAPTURER,
      );

      setTimeout(() => {
        expect(constraints?.audio).toBe(false);
        expect((constraints?.video as MediaTrackConstraintsExt).mandatory).toEqual({
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: 'screen2',
          maxFrameRate: 5,
        });
      });
    });

    it('returns constraints to get the screen stream if browser uses getUserMedia in one to one call', () => {
      const constraintsHandler = createConstraintsHandler();

      const constraints: MediaStreamConstraints | undefined = constraintsHandler.getScreenStreamConstraints(
        ScreensharingMethods.USER_MEDIA,
      );

      expect(constraints?.audio).toBe(false);
      expect(constraints?.video as MediaTrackConstraints).toEqual(
        expect.objectContaining({
          frameRate: expect.any(Number),
          mediaSource: 'screen',
        }),
      );
    });
  });

  describe('setAgcPreference', () => {
    it('stores the stringified preference for the userId', () => {
      const setItemSpy = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockReturnValue(undefined);
      const selfUserId = createUuid();
      const constraintsHandler = createConstraintsHandler(selfUserId);
      constraintsHandler.setAgcPreference(true);

      expect(setItemSpy).toHaveBeenCalledWith(expect.stringContaining(selfUserId), 'true');
    });
  });

  describe('getAgcPreference', () => {
    it('loads the preference for the userId', () => {
      const getItemSpy = vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue('true');
      const selfUserId = createUuid();
      const constraintsHandler = createConstraintsHandler(selfUserId);

      expect(constraintsHandler.getAgcPreference()).toEqual(true);
      expect(getItemSpy).toHaveBeenCalledWith(expect.stringContaining(selfUserId));
    });

    it('defaults AGC to enabled when no AGC preference is stored', () => {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue(null);
      const constraintsHandler = createConstraintsHandler();

      expect(constraintsHandler.getAgcPreference()).toEqual(true);
    });

    it('keeps AGC disabled when AGC is stored as disabled', () => {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue('false');
      const constraintsHandler = createConstraintsHandler();

      expect(constraintsHandler.getAgcPreference()).toEqual(false);
    });

    it('keeps AGC enabled when AGC is stored as enabled', () => {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue('true');
      const constraintsHandler = createConstraintsHandler();

      expect(constraintsHandler.getAgcPreference()).toEqual(true);
    });

    it('defaults AGC to enabled when the stored AGC preference is malformed', () => {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue('not-json');
      const constraintsHandler = createConstraintsHandler();

      expect(constraintsHandler.getAgcPreference()).toEqual(true);
    });

    it('defaults AGC to enabled when the stored AGC preference is not boolean', () => {
      vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem').mockReturnValue('"not-a-boolean"');
      const constraintsHandler = createConstraintsHandler();

      expect(constraintsHandler.getAgcPreference()).toEqual(true);
    });
  });
});

type MediaTrackConstraintsExt = MediaTrackConstraints & {
  mandatory: {chromeMediaSource: string; chromeMediaSourceId?: string; maxHeight?: number; minHeight?: number};
};
