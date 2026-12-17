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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, type MockedFunction, vi} from 'vitest';

import '../../../../../../test/runnerFixtures/segmenter.mocks';

import {isUndefined} from '@sindresorhus/is';
import type {WorkerProcessVideoTrackOptions} from './options';
import {defaultWorkerOpts} from './options';
import {getSegmenterModelUpdatedOptions, runSegmenter, updateSegmenterOptions} from './segmenter';
import {ImageSegmenter} from '@mediapipe/tasks-vision';
import {getSafeLogger} from '../helper/logger';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../../commons/util/testUtils';

async function writeVideoFrameToSink(writerSink: UnderlyingSink<VideoFrame>, frame: VideoFrame): Promise<void> {
  if (isUndefined(writerSink.write)) {
    throw new Error('The video frame writer was not created');
  }

  await writerSink.write(frame, {} as WritableStreamDefaultController);
}

describe('segmenter tests', () => {
  type OffscreenCanvasForTest = Pick<OffscreenCanvas, 'addEventListener' | 'removeEventListener' | 'width' | 'height'>;
  type WritableVideoStreamForTest = {
    readonly sink: UnderlyingSink<VideoFrame>;
    readonly strategy?: QueuingStrategy<VideoFrame>;
  };
  const constructorDescriptors = new Map(
    (['OffscreenCanvas', 'WritableStream', 'CountQueuingStrategy'] as const).map(constructorName => {
      return [constructorName, Object.getOwnPropertyDescriptor(globalThis, constructorName)] as const;
    }),
  );

  afterEach(() => {
    for (const [constructorName, descriptor] of constructorDescriptors) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(globalThis, constructorName);
      } else {
        Object.defineProperty(globalThis, constructorName, descriptor);
      }
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    (ImageSegmenter.createFromOptions as Mock).mockReset();

    Object.assign(globalThis, {
      OffscreenCanvas: vi.fn(function createOffscreenCanvas(): OffscreenCanvasForTest {
        return {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          width: 1,
          height: 1,
        };
      }),
    });

    Object.assign(globalThis, {
      WritableStream: vi.fn(function createWritableStream(
        sink: UnderlyingSink<VideoFrame>,
        strategy: QueuingStrategy<VideoFrame>,
      ): WritableVideoStreamForTest {
        return {
          sink,
          strategy,
        };
      }),
      CountQueuingStrategy: vi.fn(function createCountQueuingStrategy(
        options: QueuingStrategyInit,
      ): QueuingStrategyInit {
        return options;
      }),
    });
  });

  describe('getSegmenterModelUpdatedOptions', () => {
    it('returns null when model path has not changed', () => {
      expect(getSegmenterModelUpdatedOptions('model-a.tflite', 'model-a.tflite')).toBeNull();
    });

    it('returns updated options when model path changes', () => {
      expect(getSegmenterModelUpdatedOptions('model-b.tflite', 'model-a.tflite')).toEqual({
        baseOptions: {
          modelAssetPath: 'model-b.tflite',
        },
      });
    });

    it('returns updated options when current model path is undefined', () => {
      expect(getSegmenterModelUpdatedOptions('model-a.tflite', undefined)).toEqual({
        baseOptions: {
          modelAssetPath: 'model-a.tflite',
        },
      });
    });
  });

  describe('updateSegmenterOptions', () => {
    it('updates options during runtime and updates the segmenter model', async () => {
      const firstSegmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(),
      };

      (ImageSegmenter.createFromOptions as Mock).mockResolvedValueOnce(firstSegmenter);

      const {promise: writerSinkPromise, resolve: resolveWriterSink} =
        Promise.withResolvers<UnderlyingSink<VideoFrame>>();

      const readable = {
        pipeTo: vi.fn(writer => {
          resolveWriterSink(writer.sink);
          return Promise.resolve();
        }),
      } as unknown as ReadableStream;

      const canvas = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      const baseOptions: Partial<WorkerProcessVideoTrackOptions> = {
        enabled: false,
        quality: 'bypass',
        modelPath: 'model-a.tflite',
        wasmLoaderPath: '/mock/vision_wasm_internal.js',
        wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
      };

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {...defaultWorkerOpts, ...baseOptions},
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      updateSegmenterOptions({
        ...defaultWorkerOpts,
        ...baseOptions,
        modelPath: 'model-b.tflite',
      });

      const frame = {
        codedWidth: 640,
        codedHeight: 480,
        displayWidth: 640,
        displayHeight: 480,
        timestamp: 1,
        close: vi.fn(),
      } as unknown as VideoFrame;

      const writerSink = await writerSinkPromise;
      await writeVideoFrameToSink(writerSink, frame);

      expect(firstSegmenter.setOptions).toHaveBeenCalledWith({
        baseOptions: {
          modelAssetPath: 'model-b.tflite',
        },
      });
    });
  });

  it('keeps stream failure details in console text and structured attributes', async () => {
    const error = new Error('Video stream interrupted');
    const readable = {
      pipeTo: vi.fn().mockRejectedValue(error),
    } as unknown as ReadableStream;
    const canvas = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as OffscreenCanvas;
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    await runSegmenter({
      canvas,
      readable,
      workerOptions: {
        ...defaultWorkerOpts,
        modelPath: 'model-a.tflite',
        wasmLoaderPath: '/mock/vision_wasm_internal.js',
        wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
      },
      fireAndForgetInvoker,
      onMetrics: vi.fn(),
      onPerformanceSample: vi.fn(),
    });

    const loggerCreation = (getSafeLogger as MockedFunction<typeof getSafeLogger>).mock.results[0];
    if (loggerCreation?.type !== 'return') {
      throw new Error('The segmenter logger was not created');
    }

    expect(loggerCreation.value.error).toHaveBeenCalledWith(
      '[virtual-background] video error: Video stream interrupted',
      {error},
    );
    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker);
  });

  describe('runSegmenter webgl context handling', () => {
    it('closes renderer on webglcontextlost and recreates it on webglcontextrestored', async () => {
      const listeners = new Map<string, EventListener>();

      const canvas = {
        addEventListener: vi.fn((eventName: string, listener: EventListener) => {
          listeners.set(eventName, listener);
        }),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      const readable = {
        pipeTo: vi.fn().mockResolvedValue(undefined),
      } as unknown as ReadableStream;
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {
          ...defaultWorkerOpts,
          enabled: true,
          quality: 'auto',
          modelPath: 'model-a.tflite',
          wasmLoaderPath: '/mock/vision_wasm_internal.js',
          wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
        },
        fireAndForgetInvoker,
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      const {WebGLRenderer} = await import('./renderer');
      const {createClock} = await import('@enormora/clock/clock');

      const firstRenderer = (WebGLRenderer as unknown as Mock).mock.results[0].value;

      const lostEvent = {
        preventDefault: vi.fn(),
      } as unknown as Event;

      listeners.get('webglcontextlost')?.(lostEvent);

      expect(lostEvent.preventDefault).toHaveBeenCalled();
      expect(firstRenderer.close).toHaveBeenCalled();

      listeners.get('webglcontextrestored')?.({} as Event);

      expect(createClock).toHaveBeenCalled();
      expect(WebGLRenderer).toHaveBeenCalledTimes(2);

      const secondRenderer = (WebGLRenderer as unknown as Mock).mock.results[1].value;
      expect(secondRenderer).toBeDefined();

      listeners.get('webglcontextlost')?.(lostEvent);
      const rendererError = new Error('Renderer could not be recreated');
      (WebGLRenderer as unknown as Mock).mockImplementationOnce(function failToCreateRenderer(): never {
        throw rendererError;
      });
      listeners.get('webglcontextrestored')?.({} as Event);

      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [rendererError]);
    });
  });

  describe('runSegmenter restart queue', () => {
    beforeEach(() => {
      vi.clearAllMocks();

      Object.assign(globalThis, {
        OffscreenCanvas: vi.fn(function createOffscreenCanvas(): OffscreenCanvasForTest {
          return {
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            width: 1,
            height: 1,
          };
        }),
        WritableStream: vi.fn(function createWritableStream(
          sink: UnderlyingSink<VideoFrame>,
        ): WritableVideoStreamForTest {
          return {
            sink,
          };
        }),
        CountQueuingStrategy: vi.fn(function createCountQueuingStrategy(
          options: QueuingStrategyInit,
        ): QueuingStrategyInit {
          return options;
        }),
      });
    });

    it('queues segmenter restarts sequentially on repeated webglcontextrestored events', async () => {
      const listeners = new Map<string, EventListener>();

      const firstSegmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(),
      };

      const secondSegmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(),
      };

      const thirdSegmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(),
      };

      const {promise: secondSegmenterPromise, resolve: resolveSecondSegmenter} =
        Promise.withResolvers<typeof secondSegmenter>();
      const {promise: secondSegmenterStarted, resolve: signalSecondSegmenterStarted} = Promise.withResolvers<void>();
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

      (ImageSegmenter.createFromOptions as Mock)
        .mockResolvedValueOnce(firstSegmenter)
        .mockImplementationOnce(() => {
          signalSecondSegmenterStarted();

          return secondSegmenterPromise;
        })
        .mockResolvedValueOnce(thirdSegmenter);

      const canvas = {
        addEventListener: vi.fn((eventName: string, listener: EventListener) => {
          listeners.set(eventName, listener);
        }),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      const readable = {
        pipeTo: vi.fn().mockResolvedValue(undefined),
      } as unknown as ReadableStream;

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {
          ...defaultWorkerOpts,
          enabled: true,
          quality: 'auto',
          modelPath: 'model-a.tflite',
          wasmLoaderPath: '/mock/vision_wasm_internal.js',
          wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
        },
        fireAndForgetInvoker,
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      const lostEvent = {
        preventDefault: vi.fn(),
      } as unknown as Event;

      listeners.get('webglcontextlost')?.(lostEvent);

      expect(lostEvent.preventDefault).toHaveBeenCalled();

      expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(1);

      try {
        listeners.get('webglcontextrestored')?.({} as Event);
        await secondSegmenterStarted;
        expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(2);

        listeners.get('webglcontextlost')?.(lostEvent);
        listeners.get('webglcontextrestored')?.({} as Event);
        await Promise.resolve();
        expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(2);

        listeners.get('webglcontextlost')?.(lostEvent);
        listeners.get('webglcontextrestored')?.({} as Event);
        await Promise.resolve();
        expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(2);

        resolveSecondSegmenter(secondSegmenter);
        expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(2);
      } finally {
        resolveSecondSegmenter(secondSegmenter);
        await fireAndForgetInvoker.waitUntilAllSettled();
      }

      expect(ImageSegmenter.createFromOptions).toHaveBeenCalledTimes(4);
      expect(firstSegmenter.close).toHaveBeenCalled();
    });
  });

  describe('runSegmenter rendering', () => {
    it('renders the original frame when background effects are disabled', async () => {
      const segmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(),
      };

      (ImageSegmenter.createFromOptions as Mock).mockResolvedValueOnce(segmenter);

      const {promise: writerSinkPromise, resolve: resolveWriterSink} =
        Promise.withResolvers<UnderlyingSink<VideoFrame>>();

      const readable = {
        pipeTo: vi.fn(writer => {
          resolveWriterSink(writer.sink);
          return Promise.resolve();
        }),
      } as unknown as ReadableStream;

      const canvas = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {
          ...defaultWorkerOpts,
          enabled: false,
          quality: 'bypass',
          modelPath: 'model-a.tflite',
          wasmLoaderPath: '/mock/vision_wasm_internal.js',
          wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
        },
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      const frame = {
        codedWidth: 640,
        codedHeight: 480,
        displayWidth: 640,
        displayHeight: 480,
        timestamp: 1,
        close: vi.fn(),
      } as unknown as VideoFrame;

      const writerSink = await writerSinkPromise;
      await writeVideoFrameToSink(writerSink, frame);

      const {WebGLRenderer} = await import('./renderer');

      const renderer = (WebGLRenderer as unknown as Mock).mock.results[0].value;

      expect(renderer.renderPassthrough).toHaveBeenCalledWith(frame);
      expect(renderer.renderWithNewMasks).not.toHaveBeenCalled();
      expect(renderer.renderWithPreviousMask).not.toHaveBeenCalled();
      expect(segmenter.segmentForVideo).not.toHaveBeenCalled();
      expect(frame.close).toHaveBeenCalledTimes(1);
    });

    it('renders with new segmentation masks when background effects are enabled', async () => {
      const categoryTexture = {} as WebGLTexture;
      const confidenceTexture = {} as WebGLTexture;

      const categoryMask = {
        getAsWebGLTexture: vi.fn(() => {
          return categoryTexture;
        }),
        close: vi.fn(),
      };

      const confidenceMask = {
        getAsWebGLTexture: vi.fn(() => {
          return confidenceTexture;
        }),
        close: vi.fn(),
      };

      const segmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(
          (
            _source: VideoFrame,
            _timestamp: number,
            callback: (result: {categoryMask: typeof categoryMask; confidenceMasks: (typeof confidenceMask)[]}) => void,
          ) => {
            callback({
              categoryMask,
              confidenceMasks: [confidenceMask],
            });
          },
        ),
      };

      (ImageSegmenter.createFromOptions as Mock).mockResolvedValueOnce(segmenter);

      const {promise: writerSinkPromise, resolve: resolveWriterSink} =
        Promise.withResolvers<UnderlyingSink<VideoFrame>>();

      const readable = {
        pipeTo: vi.fn(writer => {
          resolveWriterSink(writer.sink);
          return Promise.resolve();
        }),
      } as unknown as ReadableStream;

      const canvas = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      const options: Partial<WorkerProcessVideoTrackOptions> = {
        enabled: true,
        quality: 'auto',
        enableFilters: false,
        modelPath: 'model-a.tflite',
        wasmLoaderPath: '/mock/vision_wasm_internal.js',
        wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
      };

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {...defaultWorkerOpts, ...options},
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      const frame = {
        codedWidth: 640,
        codedHeight: 480,
        displayWidth: 640,
        displayHeight: 480,
        timestamp: 1,
        close: vi.fn(),
      } as unknown as VideoFrame;

      const writerSink = await writerSinkPromise;
      await writeVideoFrameToSink(writerSink, frame);

      const {WebGLRenderer} = await import('./renderer');

      const renderer = (WebGLRenderer as unknown as Mock).mock.results[0].value;

      expect(segmenter.segmentForVideo).toHaveBeenCalledWith(frame, 1000, expect.any(Function));

      expect(renderer.renderWithNewMasks).toHaveBeenCalledWith(
        frame,
        expect.objectContaining(options),
        categoryTexture,
        confidenceTexture,
        false,
      );

      expect(renderer.renderPassthrough).not.toHaveBeenCalled();
      expect(renderer.renderWithPreviousMask).not.toHaveBeenCalled();

      expect(categoryMask.close).toHaveBeenCalledTimes(1);
      expect(confidenceMask.close).toHaveBeenCalledTimes(1);
      expect(frame.close).toHaveBeenCalledTimes(1);
    });

    it.each([
      {enhancePerformance: true, expectedSegmentCalls: 1, expectedPreviousMaskCalls: 1},
      {enhancePerformance: false, expectedSegmentCalls: 2, expectedPreviousMaskCalls: 0},
    ] as const)(
      'uses the expected segmentation interval when enhanced performance is $enhancePerformance',
      async ({enhancePerformance, expectedSegmentCalls, expectedPreviousMaskCalls}) => {
        const mask = {
          getAsWebGLTexture: vi.fn(() => {
            return {} as WebGLTexture;
          }),
          close: vi.fn(),
        };
        const segmenter = {
          close: vi.fn(),
          setOptions: vi.fn(),
          segmentForVideo: vi.fn(
            (
              _source: VideoFrame,
              _timestamp: number,
              callback: (result: {categoryMask: typeof mask; confidenceMasks: (typeof mask)[]}) => void,
            ) => {
              callback({categoryMask: mask, confidenceMasks: [mask]});
            },
          ),
        };

        (ImageSegmenter.createFromOptions as Mock).mockResolvedValueOnce(segmenter);

        const {promise: writerSinkPromise, resolve: resolveWriterSink} =
          Promise.withResolvers<UnderlyingSink<VideoFrame>>();
        const readable = {
          pipeTo: vi.fn((writer: {sink: UnderlyingSink<VideoFrame>}) => {
            resolveWriterSink(writer.sink);
            return Promise.resolve();
          }),
        } as unknown as ReadableStream;
        const canvas = {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        } as unknown as OffscreenCanvas;

        const options: WorkerProcessVideoTrackOptions = {
          ...defaultWorkerOpts,
          wasmLoaderPath: '/mock/vision_wasm_internal.js',
          wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
          modelPath: 'model-a.tflite',
          enabled: true,
          enhancePerformance,
          enableFilters: false,
        };

        await runSegmenter({
          canvas,
          readable,
          workerOptions: options,
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          onMetrics: vi.fn(),
          onPerformanceSample: vi.fn(),
        });

        const createFrame = (timestamp: number): VideoFrame => {
          return {
            codedWidth: 640,
            codedHeight: 480,
            displayWidth: 640,
            displayHeight: 480,
            timestamp,
            close: vi.fn(),
          } as unknown as VideoFrame;
        };

        const writerSink = await writerSinkPromise;
        await writeVideoFrameToSink(writerSink, createFrame(1));
        await writeVideoFrameToSink(writerSink, createFrame(2));

        const {WebGLRenderer} = await import('./renderer');
        const renderer = (WebGLRenderer as unknown as Mock).mock.results[0].value;

        expect(segmenter.segmentForVideo).toHaveBeenCalledTimes(expectedSegmentCalls);
        expect(renderer.renderWithPreviousMask).toHaveBeenCalledTimes(expectedPreviousMaskCalls);
      },
    );

    it('falls back to passthrough when the first segmentation result has no masks', async () => {
      const segmenter = {
        close: vi.fn(),
        setOptions: vi.fn(),
        segmentForVideo: vi.fn(
          (
            _source: VideoFrame,
            _timestamp: number,
            callback: (result: {categoryMask?: undefined; confidenceMasks?: undefined}) => void,
          ) => {
            callback({
              categoryMask: undefined,
              confidenceMasks: undefined,
            });
          },
        ),
      };

      (ImageSegmenter.createFromOptions as Mock).mockResolvedValueOnce(segmenter);

      const {promise: writerSinkPromise, resolve: resolveWriterSink} =
        Promise.withResolvers<UnderlyingSink<VideoFrame>>();

      const readable = {
        pipeTo: vi.fn(writer => {
          resolveWriterSink(writer.sink);
          return Promise.resolve();
        }),
      } as unknown as ReadableStream;

      const canvas = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as OffscreenCanvas;

      await runSegmenter({
        canvas,
        readable,
        workerOptions: {
          ...defaultWorkerOpts,
          enabled: true,
          quality: 'auto',
          enableFilters: false,
          modelPath: 'model-a.tflite',
          wasmLoaderPath: '/mock/vision_wasm_internal.js',
          wasmBinaryPath: '/mock/vision_wasm_internal.wasm',
        },
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        onMetrics: vi.fn(),
        onPerformanceSample: vi.fn(),
      });

      const frame = {
        codedWidth: 640,
        codedHeight: 480,
        displayWidth: 640,
        displayHeight: 480,
        timestamp: 1,
        close: vi.fn(),
      } as unknown as VideoFrame;

      const writerSink = await writerSinkPromise;
      await writeVideoFrameToSink(writerSink, frame);

      const {WebGLRenderer} = await import('./renderer');

      const renderer = (WebGLRenderer as unknown as Mock).mock.results[0].value;

      expect(renderer.renderPassthrough).toHaveBeenCalledWith(frame);
      expect(renderer.renderWithNewMasks).not.toHaveBeenCalled();
      expect(renderer.renderWithPreviousMask).not.toHaveBeenCalled();
      expect(frame.close).toHaveBeenCalledTimes(1);
    });
  });
});
