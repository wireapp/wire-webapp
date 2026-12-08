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

import {act, cleanup, renderHook} from '@testing-library/react';
import {vi, type Mock} from 'vitest';

import {KEY} from '../../util/keyboardUtil';

import {useKeyPressAndHold} from './useKeyPressAndHold';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'advanceTimersByTime' | 'clearAllTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

type KeyPressAndHoldTestFixture = {
  readonly onHold: Mock<() => boolean>;
  readonly onRelease: Mock<() => void>;
  readonly options: Parameters<typeof useKeyPressAndHold>[0];
};

function createKeyPressAndHoldTestFixture(): KeyPressAndHoldTestFixture {
  const onHold = vi.fn(() => {
    return true;
  });
  const onRelease = vi.fn();

  return {
    onHold,
    onRelease,
    options: {
      key: KEY.SPACE,
      onHold,
      onRelease,
      holdDelayMs: 200,
    },
  };
}

describe('useKeyPressAndHold', () => {
  beforeEach(() => {
    testTimerApi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it('triggers onHold after holdDelay and onRelease when key is released', () => {
    const fixture = createKeyPressAndHoldTestFixture();

    renderHook(() => {
      return useKeyPressAndHold(fixture.options);
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
    });

    act(() => {
      testTimerApi.advanceTimersByTime(200);
    });

    expect(fixture.onHold).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    expect(fixture.onRelease).toHaveBeenCalledTimes(1);
  });

  it('calls onRelease only when onHold returns true', () => {
    const fixture = createKeyPressAndHoldTestFixture();

    renderHook(() => {
      return useKeyPressAndHold(fixture.options);
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    expect(fixture.onRelease).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
      testTimerApi.advanceTimersByTime(200);
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    expect(fixture.onHold).toHaveBeenCalledTimes(1);
    expect(fixture.onRelease).toHaveBeenCalledTimes(1);
  });

  it("doesn't call onRelease only when onHold returns false", () => {
    const fixture = createKeyPressAndHoldTestFixture();
    const onHold = vi.fn(() => {
      return false;
    });

    renderHook(() => {
      return useKeyPressAndHold({...fixture.options, onHold});
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
      testTimerApi.advanceTimersByTime(200);
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    expect(fixture.onRelease).not.toHaveBeenCalled();
  });

  it("doesn't respond to key events when disabled", () => {
    const fixture = createKeyPressAndHoldTestFixture();

    renderHook(() => {
      return useKeyPressAndHold({...fixture.options, enabled: false});
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
      testTimerApi.advanceTimersByTime(200);
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    expect(fixture.onHold).not.toHaveBeenCalled();
    expect(fixture.onRelease).not.toHaveBeenCalled();
  });

  it('cleans up timeouts on unmount', () => {
    const fixture = createKeyPressAndHoldTestFixture();
    const {unmount} = renderHook(() => {
      return useKeyPressAndHold(fixture.options);
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
    });

    unmount();

    act(() => {
      testTimerApi.advanceTimersByTime(200);
    });

    expect(fixture.onHold).not.toHaveBeenCalled();
  });

  it('handles multiple key presses correctly', () => {
    const fixture = createKeyPressAndHoldTestFixture();

    renderHook(() => {
      return useKeyPressAndHold(fixture.options);
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
      testTimerApi.advanceTimersByTime(200);
    });

    expect(fixture.onHold).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', {key: KEY.SPACE}));
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: KEY.SPACE}));
      testTimerApi.advanceTimersByTime(200);
    });

    expect(fixture.onHold).toHaveBeenCalledTimes(2);
  });

  it('uses custom active window when provided', () => {
    const fixture = createKeyPressAndHoldTestFixture();
    const mockWindow = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as Window;

    renderHook(() => {
      return useKeyPressAndHold({...fixture.options, activeWindow: mockWindow});
    });

    expect(mockWindow.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(mockWindow.addEventListener).toHaveBeenCalledWith('keyup', expect.any(Function), true);
  });
});
