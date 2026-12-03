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

import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {WorkerProcessVideoTrackOptions} from './options';
import {runSegmenter, updateSegmenterOptions} from './segmenter';

import {Metrics} from '..';
import {Mode} from '../backgroundEffectsWorkerTypes';
import {getSafeLogger} from '../helper/logger';
import {PerformanceSample} from '../helper/samples';

const workerLogger = getSafeLogger('virtual-background-worker');
const fireAndForgetInvoker = createFireAndForgetInvoker({
  reportError(error: unknown): void {
    workerLogger.error('[virtual-background] background task failed', {error});
  },
});

globalThis.onmessage = ({data}) => {
  workerLogger.info(`[virtual-background] worker onmessage`, {data});
  const {name} = data as {name: string};
  if (name === 'options') {
    const {options: opts} = data as {options: WorkerProcessVideoTrackOptions};
    updateSegmenterOptions(opts);
  } else if (name === 'runSegmenter') {
    const {
      canvas,
      readable,
      options: opts,
    } = data as {
      canvas: OffscreenCanvas;
      readable: ReadableStream;
      options: WorkerProcessVideoTrackOptions;
    };
    runSegmenter({
      canvas,
      readable,
      workerOptions: opts,
      fireAndForgetInvoker,
      onMetrics: (stats: Metrics) => {
        globalThis.postMessage({name: 'stats', stats});
      },
      onPerformanceSample: (sample: PerformanceSample, mode: Mode) => {
        globalThis.postMessage({name: 'performanceSample', sample, mode});
      },
    }).catch((err: unknown) => {
      const errorMessage = err instanceof Error ? err.message : String(err);
      workerLogger.error(`[virtual-background] video error: ${errorMessage}`, {error: err});
      globalThis.postMessage({
        name: 'error',
        reason: 'segmenter-init-failed',
        message: errorMessage,
      });
    });
  }
};
