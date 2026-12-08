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

import {fn} from '@vitest/spy';

declare const vi: typeof import('vitest').vi;

function createReactVirtualMockModule(): Readonly<Record<string, unknown>> {
  return {
    useVirtualizer: ({count}: {count: number}) => {
      return {
        getVirtualItems: () => {
          return Array.from({length: count}, (_, index) => {
            return {index, key: index, size: 56, start: index * 56};
          });
        },
        getTotalSize: () => {
          return count * 56;
        }, // default estimated row size
        scrollToIndex: fn(),
      };
    },
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('@tanstack/react-virtual', createReactVirtualMockModule);
} else {
  vi.doMock('@tanstack/react-virtual', createReactVirtualMockModule);
}

export {};
