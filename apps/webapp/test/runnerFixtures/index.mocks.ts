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
  jest.doMock('react-router', () => {
    return {
      ...jest.requireActual<typeof import('react-router')>('react-router'),
      Navigate: vi.fn(),
    };
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('react-router', async () => {
    return {
      ...(await vitestMockingApi.importActual<typeof import('react-router')>('react-router')),
      Navigate: vi.fn(),
    };
  });
} else {
  throw new Error('Expected Jest or Vitest to register the React Router mock');
}
