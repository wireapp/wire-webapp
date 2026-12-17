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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import {describe, expect, it, vi} from 'vitest';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';
import {noop} from 'noop-esm';

import {buildMetadataAudio, isAudio, isImage, isVideo} from './assetMetaDataBuilder';

describe('AssetMetaDataBuilder', () => {
  describe('isVideo', () => {
    const video = new Blob([], {type: 'video'});
    const audio = new Blob([], {type: 'audio'});
    const image = new Blob([], {type: 'image'});
    it('detects video files', () => {
      expect(isVideo(video)).toBeTruthy();
      expect(isVideo(audio)).toBeFalsy();
      expect(isVideo(image)).toBeFalsy();
    });

    it('detects audio files', () => {
      expect(isAudio(audio)).toBeTruthy();
      expect(isAudio(video)).toBeFalsy();
      expect(isAudio(image)).toBeFalsy();
    });

    it('detects image files', () => {
      expect(isImage(image)).toBeTruthy();
      expect(isImage(audio)).toBeFalsy();
      expect(isImage(video)).toBeFalsy();
    });
  });

  it('requests close before decoding and finishes metadata independently of close', async () => {
    const decodingStarted = Promise.withResolvers<void>();
    const closing = Promise.withResolvers<void>();
    const closeError = new Error('AudioContext close failed');
    const reportedErrors: unknown[] = [];
    const fireAndForgetInvoker = createFireAndForgetInvoker({
      reportError(error) {
        reportedErrors.push(error);
      },
    });
    const calls: string[] = [];
    const close = vi.fn(() => {
      calls.push('close');

      return closing.promise;
    });
    const samples = new Float32Array(200);
    const decodedAudio: AudioBuffer = {
      duration: 1,
      length: samples.length,
      sampleRate: samples.length,
      numberOfChannels: 1,
      getChannelData() {
        return samples;
      },
      copyFromChannel: noop,
      copyToChannel: noop,
    };
    const decodeAudioData = vi.fn(() => {
      calls.push('decode');
      decodingStarted.resolve();

      return Promise.resolve(decodedAudio);
    });
    const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      value: function audioContextForTest(): Pick<AudioContext, 'close' | 'decodeAudioData'> {
        return {close, decodeAudioData};
      },
    });

    const metadata = buildMetadataAudio(new Blob([], {type: 'audio/wav'}), fireAndForgetInvoker);
    try {
      await decodingStarted.promise;
      expect(calls).toEqual(['close', 'decode']);
      await expect(metadata).resolves.toMatchObject({durationInMillis: 1000});

      closing.reject(closeError);
      await fireAndForgetInvoker.waitUntilAllSettled();
      expect(reportedErrors).toEqual([closeError]);
    } finally {
      closing.resolve();
      await fireAndForgetInvoker.waitUntilAllSettled();
      if (originalAudioContext === undefined) {
        Reflect.deleteProperty(globalThis, 'AudioContext');
      } else {
        Object.defineProperty(globalThis, 'AudioContext', originalAudioContext);
      }
    }
  });
});
