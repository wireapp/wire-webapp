/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import {vi} from 'vitest';

type CallCanvasTestHooks = {
  readonly beforeEach: (callback: () => void) => void;
  readonly afterEach: (callback: () => void) => void;
};

export function registerCallCanvasContextForTest(options: CallCanvasTestHooks): void {
  const {beforeEach, afterEach} = options;
  const canvasPrototype = HTMLCanvasElement.prototype;
  const canvases = new Set<HTMLCanvasElement>();
  let originalGetContext: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalGetContext = Object.getOwnPropertyDescriptor(canvasPrototype, 'getContext');
    const getContext = vi.fn(function getCallCanvasContext(
      this: HTMLCanvasElement,
      contextId: string,
    ): RenderingContext | null {
      if (contextId !== '2d') {
        return null;
      }

      canvases.add(this);

      const context: Pick<CanvasRenderingContext2D, 'clearRect' | 'imageSmoothingEnabled' | 'imageSmoothingQuality'> = {
        clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
      };

      return context as CanvasRenderingContext2D;
    });
    Object.defineProperty(canvasPrototype, 'getContext', {configurable: true, value: getContext, writable: true});
  });

  afterEach(() => {
    if (originalGetContext === undefined) {
      Reflect.deleteProperty(canvasPrototype, 'getContext');
    } else {
      Object.defineProperty(canvasPrototype, 'getContext', originalGetContext);
    }
    for (const canvas of canvases) {
      canvas.remove();
    }
    canvases.clear();
  });
}
