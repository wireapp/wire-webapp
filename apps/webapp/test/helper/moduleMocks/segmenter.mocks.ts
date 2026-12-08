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

import {fn} from '@vitest/spy';

import type {VideoFilter} from '../../../src/script/repositories/media/backgroundEffects/pipe/filter';
import type {WebGLRenderer} from '../../../src/script/repositories/media/backgroundEffects/pipe/renderer';

declare const vi: typeof import('vitest').vi;

function createClockMockModule(): Readonly<Record<string, unknown>> {
  return {
    createClock: fn(() => {
      return {
        setTimeout: fn((callback: () => void) => {
          callback();
          return 1;
        }),
        clearTimeout: fn(),
        setInterval: fn(),
        clearInterval: fn(),
        currentUnixEpochMilliseconds: 0,
        currentDate: new Date(0),
      };
    }),
  };
}

function createRendererMockModule(): Readonly<Record<string, unknown>> {
  return {
    WebGLRenderer: fn(function createWebGLRenderer(): Pick<
      WebGLRenderer,
      'renderWithNewMasks' | 'renderWithPreviousMask' | 'renderPassthrough' | 'close'
    > {
      return {
        renderWithNewMasks: fn(),
        renderWithPreviousMask: fn(),
        renderPassthrough: fn(),
        close: fn(),
      };
    }),
  };
}

function createTasksVisionMockModule(): Readonly<Record<string, unknown>> {
  return {
    FilesetResolver: {
      forVisionTasks: fn().mockResolvedValue({}),
    },
    ImageSegmenter: {
      createFromOptions: fn(async () => {
        return {
          close: fn(),
          setOptions: fn(),
          segmentForVideo: fn(),
        };
      }),
    },
  };
}

function createFilterMockModule(): Readonly<Record<string, unknown>> {
  return {
    VideoFilter: fn(function createVideoFilter(): Pick<VideoFilter, 'render' | 'destroy'> {
      return {
        render: fn(),
        destroy: fn(),
      };
    }),
  };
}

function createLoggerMockModule(): Readonly<Record<string, unknown>> {
  return {
    getSafeLogger: fn(() => {
      return {
        log: fn(),
        info: fn(),
        warn: fn(),
        error: fn(),
      };
    }),
  };
}

function createMetricsMockModule(): Readonly<Record<string, unknown>> {
  return {
    createMetricsWindow: fn(() => {
      return {};
    }),
    pushMetricsSample: fn(),
    buildMetrics: fn(() => {
      return {};
    }),
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('@enormora/clock/clock', createClockMockModule);
  jest.doMock('../../../src/script/repositories/media/backgroundEffects/pipe/renderer', createRendererMockModule);
  jest.doMock('@mediapipe/tasks-vision', createTasksVisionMockModule);
  jest.doMock('../../../src/script/repositories/media/backgroundEffects/pipe/filter', createFilterMockModule);
  jest.doMock('../../../src/script/repositories/media/backgroundEffects/helper/logger', createLoggerMockModule);
  jest.doMock('../../../src/script/repositories/media/backgroundEffects/helper/metrics', createMetricsMockModule);
} else {
  vi.doMock('@enormora/clock/clock', createClockMockModule);
  vi.doMock('../../../src/script/repositories/media/backgroundEffects/pipe/renderer', createRendererMockModule);
  vi.doMock('@mediapipe/tasks-vision', createTasksVisionMockModule);
  vi.doMock('../../../src/script/repositories/media/backgroundEffects/pipe/filter', createFilterMockModule);
  vi.doMock('../../../src/script/repositories/media/backgroundEffects/helper/logger', createLoggerMockModule);
  vi.doMock('../../../src/script/repositories/media/backgroundEffects/helper/metrics', createMetricsMockModule);
}

export {};
