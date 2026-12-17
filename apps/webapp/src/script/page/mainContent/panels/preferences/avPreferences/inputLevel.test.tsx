/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

import '../../../../../../../test/vitest/reactTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {render} from '@testing-library/react';
import {asyncNoop, noop} from 'noop-esm';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';

import {InputLevel, MAX_AUDIO_BULLETS} from './inputLevel';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({
    translate: key => {
      return key;
    },
  }),
);

describe('InputLevel', () => {
  let originalAudioContextDescriptor: PropertyDescriptor | undefined;

  function createAudioContextForTest(): AudioContext {
    return {
      close: asyncNoop,
      createAnalyser: () => {
        return {
          frequencyBinCount: 100,
          getByteFrequencyData: (audioLevels: Uint8Array) => {
            audioLevels.fill(128);
          },
        } as AnalyserNode;
      },
      createMediaStreamSource: () => {
        return {connect: noop, disconnect: noop} as unknown as MediaStreamAudioSourceNode;
      },
    } as unknown as AudioContext;
  }

  beforeEach(() => {
    originalAudioContextDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: createAudioContextForTest,
    });

    vi.spyOn(globalThis, 'setInterval').mockImplementation((callback: TimerHandler) => {
      if (typeof callback === 'function') {
        callback();
      }

      return 0 as unknown as ReturnType<typeof setInterval>;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();

    if (originalAudioContextDescriptor === undefined) {
      Reflect.deleteProperty(window, 'AudioContext');

      return;
    }

    Object.defineProperty(window, 'AudioContext', originalAudioContextDescriptor);
  });

  it('represents the audio input volume in an audiometer with active audio bullets', () => {
    const expectedAudioLevel = (128 / 160) * MAX_AUDIO_BULLETS;
    const mediaStream = {
      id: 'test-stream',
      getAudioTracks: () => {
        return [{}];
      },
    } as MediaStream;

    const props = {
      disabled: false,
      mediaStream,
    };

    const {container} = render(<InputLevel {...props} />, {wrapper: rootProviderWrapper});

    const activeAudioLevelBullets = container.querySelectorAll('.input-level__bullet--active');
    expect(activeAudioLevelBullets).toHaveLength(expectedAudioLevel);
  });
});
