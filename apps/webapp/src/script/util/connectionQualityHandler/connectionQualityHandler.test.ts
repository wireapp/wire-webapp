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

import {getConnectionQualityHander} from './connectionQualityHandler';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {vi, type Mock} from 'vitest';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'advanceTimersByTime' | 'clearAllTimers' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

function getAvailableConnectionQualityHandlerForTest(): NonNullable<ReturnType<typeof getConnectionQualityHander>> {
  return requireValueForTest(getConnectionQualityHander());
}

describe('connectionQualityListener', () => {
  type NetworkConnection = NonNullable<Navigator['connection']>;
  type MockedNetworkConnection = Omit<NetworkConnection, 'addEventListener' | 'removeEventListener'> & {
    addEventListener: Mock<NetworkConnection['addEventListener']>;
    removeEventListener: Mock<NetworkConnection['removeEventListener']>;
  };

  let mockConnection: MockedNetworkConnection;
  let originalConnectionDescriptor: PropertyDescriptor | undefined;
  let unsubscribe: (() => void) | undefined;

  beforeEach(() => {
    testTimerApi.useFakeTimers();
    originalConnectionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'connection');
    mockConnection = {
      effectiveType: '4g',
      addEventListener: vi.fn<NetworkConnection['addEventListener']>(),
      removeEventListener: vi.fn<NetworkConnection['removeEventListener']>(),
    } as MockedNetworkConnection;
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      enumerable: true,
      value: mockConnection,
      writable: true,
    });
    unsubscribe = undefined;
  });

  afterEach(() => {
    unsubscribe?.();
    if (originalConnectionDescriptor !== undefined) {
      Object.defineProperty(navigator, 'connection', originalConnectionDescriptor);
    } else {
      Reflect.deleteProperty(navigator, 'connection');
    }
    testTimerApi.clearAllTimers();
    testTimerApi.useRealTimers();
  });

  it('should return null if navigator.connection is not supported', () => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      enumerable: true,
      value: undefined,
      writable: true,
    });
    const handler = getConnectionQualityHander();
    expect(handler).toBeNull();
  });

  it('should initialize the handler if navigator.connection is supported', () => {
    const handler = getAvailableConnectionQualityHandlerForTest();
    expect(handler).not.toBeNull();
    expect(typeof handler.refresh).toBe('function');
    expect(typeof handler.subscribe).toBe('function');
  });

  it.each(['slow-2g', '2g', '3g'] as const)('should detect slow connections correctly', quality => {
    mockConnection.effectiveType = quality;
    const handler = getAvailableConnectionQualityHandlerForTest();
    const callback = vi.fn();
    handler.refresh(callback);
    expect(callback).toHaveBeenCalledWith(true);
  });

  it('should detect stable correctly', () => {
    mockConnection.effectiveType = '4g';
    const handler = getAvailableConnectionQualityHandlerForTest();
    const callback = vi.fn();
    handler.refresh(callback);
    expect(callback).toHaveBeenCalledWith(false);
  });

  it('should call the callback on connection change', () => {
    const handler = getAvailableConnectionQualityHandlerForTest();
    const callback = vi.fn();

    unsubscribe = handler.subscribe(callback);
    expect(callback).toHaveBeenCalled();

    mockConnection.effectiveType = '2g';
    const changeListener = mockConnection.addEventListener.mock.calls[0]?.[1];

    if (changeListener === undefined) {
      throw new Error('Expected the connection change listener to be registered');
    }

    changeListener();
    expect(callback).toHaveBeenCalledWith(true);

    mockConnection.effectiveType = '4g';
    changeListener();
    expect(callback).toHaveBeenCalledWith(false);
  });

  it('should unsubscribe properly', () => {
    const handler = getAvailableConnectionQualityHandlerForTest();
    const callback = vi.fn();
    const unsubscribe = handler.subscribe(callback);

    unsubscribe();

    expect(mockConnection.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('should refresh the connection quality periodically', () => {
    const handler = getAvailableConnectionQualityHandlerForTest();
    const callback = vi.fn();

    unsubscribe = handler.subscribe(callback);

    testTimerApi.advanceTimersByTime(60000);
    expect(callback).toHaveBeenCalledTimes(2); // Initial call + 1 refresh

    testTimerApi.advanceTimersByTime(60000);
    expect(callback).toHaveBeenCalledTimes(3); // 2nd refresh
  });
});
