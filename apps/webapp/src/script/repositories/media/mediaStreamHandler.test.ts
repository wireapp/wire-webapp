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

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import {UserState} from '../user/userState';

import {MediaConstraintsHandler} from './mediaConstraintsHandler';
import {MediaStreamHandler} from './mediaStreamHandler';
import {NoAudioInputError} from '../../error/noAudioInputError';
import {MEDIA_STREAM_ERROR} from './mediaStreamError';

describe('MediaStreamHandler', () => {
  let streamHandler: MediaStreamHandler;
  const originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'mediaDevices');
  let originalGetUserMedia = vi.fn<MediaDevices['getUserMedia']>() as MediaDevices['getUserMedia'];
  let getUserMediaMock = vi.fn<MediaDevices['getUserMedia']>();
  let mediaDevicesWasInitiallyMissing = false;
  const enhancedAudioConstraints = {
    autoGainControl: true,
    echoCancellation: true,
    noiseSuppression: true,
  };

  const userState = {
    self: () => {
      return {id: ''};
    },
  } as UserState;

  const mediaConstraintsHandler = new MediaConstraintsHandler(userState);

  beforeAll(() => {
    if (window.navigator.mediaDevices === undefined) {
      mediaDevicesWasInitiallyMissing = true;
      Object.defineProperty(window.navigator, 'mediaDevices', {
        configurable: true,
        value: {getUserMedia: vi.fn<MediaDevices['getUserMedia']>()},
      });
    }

    originalGetUserMedia = window.navigator.mediaDevices.getUserMedia;
  });

  beforeEach(() => {
    getUserMediaMock = vi.fn<MediaDevices['getUserMedia']>();
    window.navigator.mediaDevices.getUserMedia = getUserMediaMock;
    streamHandler = new MediaStreamHandler(mediaConstraintsHandler);
  });

  afterEach(() => {
    window.navigator.mediaDevices.getUserMedia = originalGetUserMedia;
  });

  afterAll(() => {
    if (mediaDevicesWasInitiallyMissing) {
      Reflect.deleteProperty(window.navigator, 'mediaDevices');
      return;
    }

    if (originalMediaDevicesDescriptor !== undefined) {
      Object.defineProperty(window.navigator, 'mediaDevices', originalMediaDevicesDescriptor);
    }
  });

  describe('requestMediaStream', () => {
    const requestedMediaStream = {
      getTracks: () => {
        return [];
      },
    } as unknown as MediaStream;

    it('requests audio streams', async () => {
      getUserMediaMock.mockReturnValue(Promise.resolve(requestedMediaStream));

      const mediaStream = await streamHandler.requestMediaStream(true, false, false, true);

      expect(mediaStream).toBe(requestedMediaStream);
      expect(getUserMediaMock).toHaveBeenCalledWith(
        expect.objectContaining({audio: enhancedAudioConstraints, video: undefined}),
      );
    });

    it('requests video streams', async () => {
      getUserMediaMock.mockReturnValue(Promise.resolve(requestedMediaStream));

      const mediaStream = await streamHandler.requestMediaStream(false, true, false, true);

      expect(mediaStream).toBe(requestedMediaStream);
      expect(getUserMediaMock).toHaveBeenCalledWith(
        expect.objectContaining({audio: undefined, video: expect.any(Object)}),
      );
    });

    it('requests audio and video streams', async () => {
      getUserMediaMock.mockReturnValue(Promise.resolve(requestedMediaStream));

      const mediaStream = await streamHandler.requestMediaStream(true, true, false, true);

      expect(mediaStream).toBe(requestedMediaStream);
      expect(getUserMediaMock).toHaveBeenCalledWith(
        expect.objectContaining({audio: enhancedAudioConstraints, video: expect.any(Object)}),
      );
    });

    it('throws NoAudioInputError when requesting audio fails with NotAllowedError', async () => {
      const error = new Error('Permission denied');
      error.name = MEDIA_STREAM_ERROR.NOT_ALLOWED_ERROR;

      getUserMediaMock.mockReturnValue(Promise.reject(error));

      await expect(streamHandler.requestMediaStream(true, false, false, true)).rejects.toBeInstanceOf(
        NoAudioInputError,
      );
    });

    it('throws NoAudioInputError when microphone permission is denied with DOMException', async () => {
      const error = new DOMException('Permission denied', MEDIA_STREAM_ERROR.NOT_ALLOWED_ERROR);

      getUserMediaMock.mockReturnValue(Promise.reject(error));

      await expect(streamHandler.requestMediaStream(true, false, false, true)).rejects.toBeInstanceOf(
        NoAudioInputError,
      );
    });
  });
});
