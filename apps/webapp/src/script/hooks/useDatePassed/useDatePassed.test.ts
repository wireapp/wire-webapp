/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {cleanup, renderHook, act} from '@testing-library/react';
import {vi} from 'vitest';

import {useDatePassed} from './useDatePassed';

type TestTimerApi = Pick<
  typeof jest,
  'useFakeTimers' | 'setSystemTime' | 'advanceTimersByTime' | 'clearAllTimers' | 'useRealTimers'
>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;
const baseTimeMilliseconds = new Date('2024-01-01T00:00:00.000Z').getTime();

describe('useDatePassed', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
    testTimerApi.setSystemTime(new Date(baseTimeMilliseconds));
  });

  afterEach(() => {
    cleanup();
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it('does not call the callback when target date is in the future', () => {
    const callback = vi.fn();
    const target = new Date(baseTimeMilliseconds + 2000);

    renderHook(() => {
      return useDatePassed({target, callback});
    });

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).not.toHaveBeenCalled();
  });

  it('calls the callback when target date has passed', () => {
    const callback = vi.fn();
    const target = new Date(baseTimeMilliseconds + 1000);

    renderHook(() => {
      return useDatePassed({target, callback});
    });

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('calls the callback when dates are equal', () => {
    const callback = vi.fn();
    const target = new Date(baseTimeMilliseconds);

    renderHook(() => {
      return useDatePassed({target, callback});
    });

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('does not call the callback when hook is disabled', () => {
    const callback = vi.fn();
    const target = new Date(baseTimeMilliseconds + 1000);

    const {rerender} = renderHook(
      ({enabled, target}) => {
        return useDatePassed({target, callback, enabled});
      },
      {
        initialProps: {enabled: false, target},
      },
    );

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).not.toHaveBeenCalled();

    const newTarget = new Date(baseTimeMilliseconds + 2000);
    rerender({enabled: true, target: newTarget});

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('resets and works again when the target changes after the date has passed', () => {
    const callback = vi.fn();
    const target = new Date(baseTimeMilliseconds + 1000);

    const {rerender} = renderHook(
      ({target, enabled}) => {
        return useDatePassed({target, callback, enabled});
      },
      {
        initialProps: {target, enabled: true},
      },
    );

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).toHaveBeenCalledTimes(1);

    callback.mockClear();

    rerender({target, enabled: false});

    const newTarget = new Date(baseTimeMilliseconds + 2000);
    rerender({target: newTarget, enabled: true});

    act(() => {
      testTimerApi.advanceTimersByTime(1000);
    });
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
