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

import {cleanup} from '@testing-library/react';
import {afterAll, afterEach, beforeAll, vi} from 'vitest';

const reactTestEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean | undefined;
};
let previousReactActEnvironment: boolean | undefined;

afterEach(cleanup);

// Preserve React Testing Library's automatic act environment for the suite.
beforeAll(() => {
  previousReactActEnvironment = reactTestEnvironment.IS_REACT_ACT_ENVIRONMENT;
  reactTestEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
});

afterAll(() => {
  reactTestEnvironment.IS_REACT_ACT_ENVIRONMENT = previousReactActEnvironment;
});

function createIntersectionObserver(
  _callback: IntersectionObserverCallback,
  options: IntersectionObserverInit = {},
): IntersectionObserver {
  return {
    disconnect: vi.fn(),
    observe: vi.fn(),
    root: options.root ?? null,
    rootMargin: options.rootMargin ?? '0px',
    scrollMargin: '0px',
    takeRecords: vi.fn(() => {
      return [];
    }),
    thresholds: Array.isArray(options.threshold) ? options.threshold : [options.threshold ?? 0],
    unobserve: vi.fn(),
  };
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'IntersectionObserver', {
    configurable: true,
    value: vi.fn(createIntersectionObserver),
    writable: true,
  });
}
