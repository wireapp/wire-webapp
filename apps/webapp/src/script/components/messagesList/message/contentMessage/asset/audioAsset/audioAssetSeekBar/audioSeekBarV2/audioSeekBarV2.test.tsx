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

import '../../../../../../../../../../test/vitest/reactTestSetup';

import {act, fireEvent, render} from '@testing-library/react';

import {FileAsset} from '../../../../../../../../repositories/entity/message/fileAsset';

import {AudioSeekBarNew} from './audioSeekBarV2';
import {describe, expect, it} from 'vitest';

describe('AudioSeekBarNew', () => {
  const getAudioAsset = (): FileAsset => {
    return {
      meta: {
        loudness: new Uint8Array(
          Array.from({length: 200}, (item, index) => {
            return index;
          }),
        ),
      },
    } as unknown as FileAsset;
  };

  const createAudioElement = (currentTime = 0): HTMLAudioElement => {
    const audioElement = document.createElement('audio');
    Object.defineProperty(audioElement, 'duration', {
      get: () => {
        return 1000;
      },
    });
    audioElement.currentTime = currentTime;
    return audioElement;
  };

  type GetDefaultPropsResult = {asset: FileAsset; audioElement: HTMLAudioElement; disabled: boolean};
  const getDefaultProps = (): GetDefaultPropsResult => {
    return {
      asset: getAudioAsset(),
      audioElement: createAudioElement(),
      disabled: false,
    };
  };

  it('renders level indicators for the audio asset', () => {
    const {container} = render(<AudioSeekBarNew {...getDefaultProps()} />);
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });

  it('updates on audio events', () => {
    const audioElement = createAudioElement(500);
    const {container} = render(<AudioSeekBarNew {...getDefaultProps()} audioElement={audioElement} />);

    const clipPathWidth = (): string | null | undefined => {
      return container.querySelector('svg rect')?.getAttribute('width');
    };

    act(() => {
      audioElement.dispatchEvent(new Event('timeupdate'));
    });

    expect(clipPathWidth()).toEqual('0.5');

    act(() => {
      audioElement.dispatchEvent(new Event('ended'));
    });

    expect(clipPathWidth()).toEqual('0');
  });

  it('updates the currentTime on click', () => {
    const props = getDefaultProps();
    const {container} = render(<AudioSeekBarNew {...props} />);
    const svg = container.querySelector('svg') as SVGElement;
    Object.defineProperty(svg, 'clientWidth', {
      get: () => {
        return 100;
      },
    });

    const expected = 500;
    act(() => {
      fireEvent.click(svg, {clientX: 50});
    });

    expect(props.audioElement.currentTime).toBeCloseTo(expected);
  });
});
