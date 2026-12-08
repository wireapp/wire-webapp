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

import type {VideoFilter} from '../../src/script/repositories/media/backgroundEffects/pipe/filter';
import type {WebGLRenderer} from '../../src/script/repositories/media/backgroundEffects/pipe/renderer';

function createClockMockModule(): Readonly<Record<string, unknown>> {
  return {
    createClock: vi.fn(() => {
      return {
        setTimeout: vi.fn((callback: () => void) => {
          callback();
          return 1;
        }),
        clearTimeout: vi.fn(),
        setInterval: vi.fn(),
        clearInterval: vi.fn(),
        currentUnixEpochMilliseconds: 0,
        currentDate: new Date(0),
      };
    }),
  };
}

function createRendererMockModule(): Readonly<Record<string, unknown>> {
  return {
    WebGLRenderer: vi.fn(function createWebGLRenderer(): Pick<
      WebGLRenderer,
      'renderWithNewMasks' | 'renderWithPreviousMask' | 'renderPassthrough' | 'close'
    > {
      return {
        renderWithNewMasks: vi.fn(),
        renderWithPreviousMask: vi.fn(),
        renderPassthrough: vi.fn(),
        close: vi.fn(),
      };
    }),
  };
}

function createTasksVisionMockModule(): Readonly<Record<string, unknown>> {
  return {
    FilesetResolver: {
      forVisionTasks: vi.fn().mockResolvedValue({}),
    },
    ImageSegmenter: {
      createFromOptions: vi.fn(async () => {
        return {
          close: vi.fn(),
          setOptions: vi.fn(),
          segmentForVideo: vi.fn(),
        };
      }),
    },
  };
}

function createFilterMockModule(): Readonly<Record<string, unknown>> {
  return {
    VideoFilter: vi.fn(function createVideoFilter(): Pick<VideoFilter, 'render' | 'destroy'> {
      return {
        render: vi.fn(),
        destroy: vi.fn(),
      };
    }),
  };
}

function createLoggerMockModule(): Readonly<Record<string, unknown>> {
  return {
    getSafeLogger: vi.fn(() => {
      return {
        log: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
    }),
  };
}

function createMetricsMockModule(): Readonly<Record<string, unknown>> {
  return {
    createMetricsWindow: vi.fn(() => {
      return {};
    }),
    pushMetricsSample: vi.fn(),
    buildMetrics: vi.fn(() => {
      return {};
    }),
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('@enormora/clock/clock', createClockMockModule);
  jest.doMock('../../src/script/repositories/media/backgroundEffects/pipe/renderer', createRendererMockModule);
  jest.doMock('@mediapipe/tasks-vision', createTasksVisionMockModule);
  jest.doMock('../../src/script/repositories/media/backgroundEffects/pipe/filter', createFilterMockModule);
  jest.doMock('../../src/script/repositories/media/backgroundEffects/helper/logger', createLoggerMockModule);
  jest.doMock('../../src/script/repositories/media/backgroundEffects/helper/metrics', createMetricsMockModule);
} else {
  vi.doMock('@enormora/clock/clock', createClockMockModule);
  vi.doMock('../../src/script/repositories/media/backgroundEffects/pipe/renderer', createRendererMockModule);
  vi.doMock('@mediapipe/tasks-vision', createTasksVisionMockModule);
  vi.doMock('../../src/script/repositories/media/backgroundEffects/pipe/filter', createFilterMockModule);
  vi.doMock('../../src/script/repositories/media/backgroundEffects/helper/logger', createLoggerMockModule);
  vi.doMock('../../src/script/repositories/media/backgroundEffects/helper/metrics', createMetricsMockModule);
}

export {};
