/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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
import type {ReactElement} from 'react';

import {EntropyData} from '../../../src/script/util/entropy';

type EntropyCanvasMockProps = {
  readonly ariaLabel?: string;
  readonly onProgress: (entropyData: InstanceType<typeof EntropyData>, percent: number, pause: boolean) => void;
};

type EntropyCanvasMockModule = {
  readonly EntropyCanvas: (options: EntropyCanvasMockProps) => ReactElement;
};

const DEFAULT_ENTROPY_PERCENT = 25;

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function createEntropyCanvasMock(): EntropyCanvasMockModule {
  return {
    EntropyCanvas: ({ariaLabel, onProgress}: EntropyCanvasMockProps) => {
      return (
        <button
          type="button"
          aria-label={ariaLabel}
          onClick={() => {
            return onProgress(new EntropyData(), DEFAULT_ENTROPY_PERCENT, false);
          }}
        >
          Mock entropy canvas
        </button>
      );
    },
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/auth/component/entropyCanvas', createEntropyCanvasMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/auth/component/entropyCanvas', createEntropyCanvasMock);
} else {
  throw new Error('Expected Jest or Vitest to register the entropy canvas mock');
}
