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
import {vi} from 'vitest';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

if (typeof jest !== 'undefined') {
  jest.doMock('../../src/script/hooks/useKeyPressAndHold/useKeyPressAndHold', () => {
    return {
      useKeyPressAndHold: vi.fn(),
    };
  });

  jest.doMock('../../src/script/components/appNotification/appNotification', () => {
    return {
      useAppNotification: vi.fn(),
    };
  });

  jest.doMock('../../src/script/hooks/useActiveWindow', () => {
    return {
      useActiveWindowState: {
        getState: vi.fn().mockReturnValue({
          activeWindow: {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          } as unknown as Window,
        }),
      },
    };
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../src/script/hooks/useKeyPressAndHold/useKeyPressAndHold', () => {
    return {
      useKeyPressAndHold: vi.fn(),
    };
  });

  vitestMockingApi.doMock('../../src/script/components/appNotification/appNotification', () => {
    return {
      useAppNotification: vi.fn(),
    };
  });

  vitestMockingApi.doMock('../../src/script/hooks/useActiveWindow', () => {
    return {
      useActiveWindowState: {
        getState: vi.fn().mockReturnValue({
          activeWindow: {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          } as unknown as Window,
        }),
      },
    };
  });
} else {
  throw new Error('Expected Jest or Vitest to register space-to-unmute mocks');
}
