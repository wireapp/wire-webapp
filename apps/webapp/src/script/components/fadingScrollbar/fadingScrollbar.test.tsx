/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {restoreAllMocks, spyOn} from '@vitest/spy';
import {noop} from 'noop-esm';

import {registerTestIdAttributeForEachTest} from '../../util/test/registerTestIdAttributeForEachTest';

import {FadingScrollbar, parseColor} from './fadingScrollbar';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'advanceTimersByTime' | 'clearAllTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

describe('FadingScrollbar', () => {
  let step: FrameRequestCallback = noop;

  beforeEach(() => {
    testTimerApi.useFakeTimers();
    step = noop;
    spyOn(window, 'requestAnimationFrame').mockImplementation(frameCallback => {
      step = frameCallback;

      return 0;
    });
  });

  afterEach(() => {
    cleanup();
    restoreAllMocks();
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  const getAlpha = (element: HTMLElement): number => {
    const [, , , a] = parseColor(element.style.getPropertyValue('--scrollbar-color'));
    return a;
  };

  it('fade scrollbar in when mouse enters and fades out after debounce', () => {
    const {getByTestId} = render(
      <FadingScrollbar data-uie-name="fading-scrollbar" style={{'--scrollbar-color': 'rgba(0,0,0,0)'} as any}>
        <div>hello</div>
      </FadingScrollbar>,
    );
    const scrollingElement = getByTestId('fading-scrollbar');

    act(() => {
      fireEvent.mouseEnter(scrollingElement);
    });
    expect(getAlpha(scrollingElement)).toEqual(0.05);

    // Run fade in animation
    for (let i = 0; i < 20; i++) {
      act(() => {
        step(0);
      });
    }
    expect(getAlpha(scrollingElement)).toBeGreaterThanOrEqual(1);

    // Fast forward past the debounce time
    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });

    // Run fade out animation
    for (let i = 0; i < 20; i++) {
      act(() => {
        step(0);
      });
    }
    expect(getAlpha(scrollingElement)).toBeLessThanOrEqual(0);
  });

  it('fades scrollbar out when mouse leaves', () => {
    const {getByTestId} = render(
      <FadingScrollbar data-uie-name="fading-scrollbar" style={{'--scrollbar-color': 'rgba(0,0,0,1)'} as any}>
        <div>hello</div>
      </FadingScrollbar>,
    );

    const scrollingElement = getByTestId('fading-scrollbar');

    act(() => {
      fireEvent.mouseLeave(scrollingElement);
    });

    expect(getAlpha(scrollingElement)).toEqual(0.95);

    for (let i = 0; i < 20; i++) {
      act(() => {
        step(0);
      });
    }
    expect(getAlpha(scrollingElement)).toBeLessThanOrEqual(0);
  });
});
