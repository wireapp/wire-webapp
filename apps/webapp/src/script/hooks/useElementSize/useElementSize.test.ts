/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import '../../../../test/vitest/reactTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {createElement, type ReactElement} from 'react';

import {act, render, renderHook} from '@testing-library/react';
import {noop} from 'noop-esm';

import {useElementSize} from './useElementSize';

describe('useElementSize', () => {
  let mockObserve: Mock;
  let mockDisconnect: Mock;
  let observerCallback: ResizeObserverCallback;
  let mockObserverInstance: ResizeObserver;
  let originalResizeObserverDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    mockObserve = vi.fn();
    mockDisconnect = vi.fn();
    observerCallback = noop;

    originalResizeObserverDescriptor = Object.getOwnPropertyDescriptor(window, 'ResizeObserver');
    window.ResizeObserver = class MockResizeObserver implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observerCallback = callback;
        mockObserverInstance = this;
      }
      observe = mockObserve;
      disconnect = mockDisconnect;
      unobserve = vi.fn();
    } as unknown as typeof window.ResizeObserver;
  });

  afterEach(() => {
    vi.restoreAllMocks();

    if (originalResizeObserverDescriptor === undefined) {
      Reflect.deleteProperty(window, 'ResizeObserver');

      return;
    }

    Object.defineProperty(window, 'ResizeObserver', originalResizeObserverDescriptor);
  });

  type RenderedElementSizeHook = {
    readonly result: {readonly current: ReturnType<typeof useElementSize>};
    readonly unmount: () => void;
  };

  function renderElementSizeHook(): RenderedElementSizeHook {
    let currentResult: ReturnType<typeof useElementSize> | undefined;

    function ElementSizeTestHarness(): ReactElement {
      currentResult = useElementSize();

      return createElement('div', {ref: currentResult.ref});
    }

    const renderedElement = render(createElement(ElementSizeTestHarness));

    return {
      result: {
        get current(): ReturnType<typeof useElementSize> {
          if (currentResult === undefined) {
            throw new Error('Expected the element-size hook to render');
          }

          return currentResult;
        },
      },
      unmount: renderedElement.unmount,
    };
  }

  it('initializes with zero dimensions', () => {
    const {result} = renderHook(() => {
      return useElementSize();
    });
    expect(result.current.width).toBe(0);
    expect(result.current.height).toBe(0);
  });

  it('updates dimensions when resize is observed', () => {
    const {result} = renderElementSizeHook();

    act(() => {
      observerCallback(
        [
          {
            contentRect: {width: 100, height: 200},
          } as ResizeObserverEntry,
        ],
        mockObserverInstance,
      );
    });

    expect(result.current.width).toBe(100);
    expect(result.current.height).toBe(200);
  });

  it('disconnects observer on unmount', () => {
    const {unmount} = renderElementSizeHook();

    unmount();

    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('does not observe if ref is null', () => {
    const {result} = renderHook(() => {
      return useElementSize();
    });

    expect(result.current.ref.current).toBeNull();
    expect(mockObserve).not.toHaveBeenCalled();
  });

  it('handles invalid entries array', () => {
    const {result} = renderElementSizeHook();

    const initialWidth = result.current.width;
    const initialHeight = result.current.height;

    act(() => {
      observerCallback(null as unknown as ResizeObserverEntry[], mockObserverInstance);
    });

    expect(result.current.width).toBe(initialWidth);
    expect(result.current.height).toBe(initialHeight);
  });

  it('handles empty entries array', () => {
    const {result} = renderElementSizeHook();

    const initialWidth = result.current.width;
    const initialHeight = result.current.height;

    act(() => {
      observerCallback([], mockObserverInstance);
    });

    expect(result.current.width).toBe(initialWidth);
    expect(result.current.height).toBe(initialHeight);
  });

  it('handles multiple resize observations', () => {
    const {result} = renderElementSizeHook();

    act(() => {
      observerCallback(
        [
          {
            contentRect: {width: 100, height: 200},
          } as ResizeObserverEntry,
        ],
        mockObserverInstance,
      );
    });

    expect(result.current.width).toBe(100);
    expect(result.current.height).toBe(200);

    act(() => {
      observerCallback(
        [
          {
            contentRect: {width: 150, height: 250},
          } as ResizeObserverEntry,
        ],
        mockObserverInstance,
      );
    });

    expect(result.current.width).toBe(150);
    expect(result.current.height).toBe(250);
  });

  it('works with different HTML element types', () => {
    let canvasResult: ReturnType<typeof useElementSize<HTMLCanvasElement>> | undefined;

    function CanvasSizeTestHarness(): ReactElement {
      canvasResult = useElementSize<HTMLCanvasElement>();

      return createElement('canvas', {ref: canvasResult.ref});
    }

    render(createElement(CanvasSizeTestHarness));

    if (canvasResult === undefined) {
      throw new Error('Expected the canvas-size hook to render');
    }
    const canvasElement = canvasResult.ref.current;
    if (canvasElement === null) {
      throw new Error('Expected the canvas element to be attached to the hook ref');
    }

    act(() => {
      observerCallback(
        [
          {
            contentRect: {width: 100, height: 200},
          } as ResizeObserverEntry,
        ],
        mockObserverInstance,
      );
    });

    if (canvasResult === undefined) {
      throw new Error('Expected the canvas-size hook to render after resizing');
    }

    expect(canvasResult.ref.current).toBe(canvasElement);
    expect(canvasResult.width).toBe(100);
    expect(canvasResult.height).toBe(200);
  });

  it('maintains previous dimensions when entries array is invalid', () => {
    const {result} = renderElementSizeHook();

    const initialWidth = result.current.width;
    const initialHeight = result.current.height;

    act(() => {
      observerCallback(null as unknown as ResizeObserverEntry[], mockObserverInstance);
    });

    expect(result.current.width).toBe(initialWidth);
    expect(result.current.height).toBe(initialHeight);
  });
});
