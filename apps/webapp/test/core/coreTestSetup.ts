/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import 'fake-indexeddb/auto';

import {afterEach, beforeEach, vi} from 'vitest';

function createLocalStorage(): Storage {
  const entries = new Map<string, string>();

  return {
    setItem(key: string, value: string): void {
      entries.set(String(key), String(value));
    },
    getItem(key: string): string | null {
      const value = entries.get(String(key));

      return value === undefined ? null : value;
    },
    removeItem(key: string): void {
      entries.delete(String(key));
    },
    get length() {
      return entries.size;
    },
    key(index: number): string | null {
      const keys = Array.from(entries.keys());
      const key = keys[index];

      return key === undefined ? null : key;
    },
    clear(): void {
      entries.clear();
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: createLocalStorage(),
});

afterEach(() => {
  globalThis.localStorage.clear();
});
