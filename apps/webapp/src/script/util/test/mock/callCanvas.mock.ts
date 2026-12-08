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

import {spyOn} from '@vitest/spy';

type CallCanvasTestHooks = {
  readonly beforeEach: (callback: () => void) => void;
  readonly afterEach: (callback: () => void) => void;
};

export function registerCallCanvasContextForTest(options: CallCanvasTestHooks): void {
  const {beforeEach, afterEach} = options;
  const canvases = new Set<HTMLCanvasElement>();
  let restoreCanvasContext: (() => void) | undefined;

  beforeEach(() => {
    const getContext = spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function getCallCanvasContext(this: HTMLCanvasElement, contextId: string): RenderingContext | null {
        if (contextId !== '2d') {
          return null;
        }

        canvases.add(this);

        return {imageSmoothingEnabled: false, imageSmoothingQuality: 'low'} as CanvasRenderingContext2D;
      },
    );
    restoreCanvasContext = () => {
      getContext.mockRestore();
    };
  });

  afterEach(() => {
    restoreCanvasContext?.();
    for (const canvas of canvases) {
      canvas.remove();
    }
    canvases.clear();
  });
}
