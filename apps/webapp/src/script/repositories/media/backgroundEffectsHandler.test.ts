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

import {vi, type Mock, type MockInstance} from 'vitest';

import '../../../../test/runnerFixtures/backgroundEffectsHandler.mocks';

import {BackgroundEffectsHandler, ReleasableMediaStream} from './backgroundEffectsHandler';
import {backgroundEffectsStore} from './useBackgroundEffectsStore';
import {loadBackgroundSource} from './videoBackgroundEffects';
import {SELFIE_MULTICLASS_MODEL_PATH, SELFIE_SEGMENTER_MODEL_PATH} from './backgroundEffects/pipe/options';
import {detectCapabilities} from './backgroundEffects/helper/capability';
import {createFireAndForgetInvokerForTest} from '../../page/testSupport/rootContextTestSupport';
import {getStorage} from '../../util/localStorage';

function createBackgroundEffectsHandlerForTest(
  controller: ConstructorParameters<typeof BackgroundEffectsHandler>[0],
): BackgroundEffectsHandler {
  return new BackgroundEffectsHandler(controller, createFireAndForgetInvokerForTest());
}

type BackgroundEffectsTestTimers = Pick<typeof jest, 'useFakeTimers' | 'useRealTimers' | 'runOnlyPendingTimers'>;
const backgroundEffectsTestTimers =
  (globalThis as typeof globalThis & {readonly vi?: BackgroundEffectsTestTimers}).vi ?? jest;

describe('BackgroundEffectsHandler', () => {
  let mockController: any;
  let mockStorage: any;
  const unsubscribeFromBackgroundEffects = new Set<() => void>();
  const originalSubscribe = backgroundEffectsStore.subscribe;
  let subscribeForTest: MockInstance<typeof originalSubscribe>;
  let originalMediaStream: PropertyDescriptor | undefined;

  afterEach(() => {
    try {
      backgroundEffectsTestTimers.runOnlyPendingTimers();
    } finally {
      for (const unsubscribe of unsubscribeFromBackgroundEffects) {
        unsubscribe();
      }
      unsubscribeFromBackgroundEffects.clear();
      subscribeForTest.mockRestore();
      backgroundEffectsTestTimers.useRealTimers();
      if (originalMediaStream === undefined) {
        Reflect.deleteProperty(globalThis, 'MediaStream');
      } else {
        Object.defineProperty(globalThis, 'MediaStream', originalMediaStream);
      }
      backgroundEffectsStore.setState(backgroundEffectsStore.getInitialState());
    }
  });

  beforeEach(() => {
    backgroundEffectsTestTimers.useFakeTimers();
    vi.clearAllMocks();
    (loadBackgroundSource as Mock).mockReset();
    subscribeForTest = vi.spyOn(backgroundEffectsStore, 'subscribe').mockImplementation(listener => {
      const unsubscribe = originalSubscribe(listener);
      unsubscribeFromBackgroundEffects.add(unsubscribe);

      return unsubscribe;
    });
    originalMediaStream = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
    Object.defineProperty(globalThis, 'MediaStream', {
      configurable: originalMediaStream?.configurable ?? true,
      writable: originalMediaStream?.writable ?? true,
      value: function createMediaStreamForTest(
        tracks: readonly MediaStreamTrack[],
      ): Pick<MediaStream, 'getVideoTracks'> {
        return {
          getVideoTracks() {
            return [...tracks];
          },
        };
      },
    });
    mockController = {
      isProcessing: vi.fn().mockReturnValue(false),
      start: vi.fn(),
      stop: vi.fn(),
      setMode: vi.fn(),
      setBlurStrength: vi.fn(),
      setBackgroundSource: vi.fn(),
      setModelPath: vi.fn(),
      setEnhancePerformance: vi.fn(),
    };

    mockStorage = {
      getItem: vi.fn(),
      setItem: vi.fn(),
    };

    (getStorage as Mock).mockReturnValue(mockStorage);
    (detectCapabilities as Mock).mockReturnValue({webgl2: true});
  });

  function createMockStream(withTrack = true): MediaStream {
    return {
      getVideoTracks: () => {
        return withTrack
          ? [
              {
                stop: vi.fn(),
              },
            ]
          : [];
      },
    } as unknown as MediaStream;
  }

  it('returns original stream if effect is none', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    const stream = createMockStream();

    const result = await handler.applyBackgroundEffect(stream);

    expect(result.applied).toBe(false);
    expect(result.media).toBeInstanceOf(ReleasableMediaStream);
  });

  it('returns original stream if no video track exists', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    const stream = createMockStream(false);

    const result = await handler.applyBackgroundEffect(stream);

    expect(result.applied).toBe(false);
  });

  it('applies blur effect successfully', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    const outputTrack = {stop: vi.fn()};

    mockController.start.mockResolvedValue({
      outputTrack,
      stop: vi.fn(),
    });

    const stream = createMockStream();

    const result = await handler.applyBackgroundEffect(stream);

    expect(result.applied).toBe(true);
    expect(mockController.start).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: 'blur',
      }),
    );
    expect(mockController.setMode).not.toHaveBeenCalled();
    expect(mockController.setBlurStrength).not.toHaveBeenCalled();
  });

  it('applies virtual background successfully', async () => {
    (loadBackgroundSource as Mock).mockResolvedValue('mock-bg');

    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({
      type: 'virtual',
      backgroundId: 'bg1',
    });

    const outputTrack = {stop: vi.fn()};

    mockController.start.mockResolvedValue({
      outputTrack,
      stop: vi.fn(),
    });

    const stream = createMockStream();

    const result = await handler.applyBackgroundEffect(stream);

    expect(result.applied).toBe(true);
    expect(loadBackgroundSource).toHaveBeenCalledWith('bg1');
    expect(mockController.start).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: 'virtual',
      }),
    );
    expect(mockController.setMode).not.toHaveBeenCalled();
    expect(mockController.setBackgroundSource).not.toHaveBeenCalled();
  });

  it('handles controller error gracefully', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    mockController.start.mockRejectedValue(new Error('fail'));

    const stream = createMockStream();

    const result = await handler.applyBackgroundEffect(stream);

    expect(result.applied).toBe(false);
  });

  it('falls back to default virtual when custom has no source', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({type: 'custom'});

    expect(backgroundEffectsStore.getState().preferredEffect.type).toBe('virtual');
  });

  it('saves the performance panel preference to the existing storage key', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.savePerformancePanelEnabledStateInStore(true);

    expect(mockStorage.setItem).toHaveBeenCalledWith('video-background-effects-feature-enabled', 'true');
    expect(backgroundEffectsStore.getState().isPerformancePanelEnabled).toBe(true);
  });

  it('reads the performance panel preference from storage', () => {
    mockStorage.getItem.mockReturnValue('true');

    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    expect(handler.isBackgroundEffectEnabled()).toBe(true);
    expect(backgroundEffectsStore.getState().isPerformancePanelEnabled).toBe(true);
  });

  it('releases processed stream correctly', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    const outputTrack = {stop: vi.fn()};
    const stop = vi.fn();

    mockController.start.mockResolvedValue({outputTrack, stop});

    const stream = createMockStream();
    const result = await handler.applyBackgroundEffect(stream);

    result.media.release();

    expect(stop).toHaveBeenCalled();
  });

  it('applies the requested quality tier when processing is restarted', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});
    handler.setQualityTier('performance');

    let isProcessing = false;
    mockController.isProcessing.mockImplementation(() => {
      return isProcessing;
    });
    mockController.start.mockImplementation(async () => {
      isProcessing = true;
      return {
        stop: vi.fn(() => {
          return (isProcessing = false);
        }),
      };
    });

    const stream = createMockStream();
    const firstResult = await handler.applyBackgroundEffect(stream);
    firstResult.media.release();
    const secondResult = await handler.applyBackgroundEffect(stream);

    expect(secondResult.applied).toBe(true);
    expect(mockController.start).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        modelPath: SELFIE_SEGMENTER_MODEL_PATH,
        enhancePerformance: true,
      }),
    );
    expect(backgroundEffectsStore.getState().qualityTier).toBe('performance');
  });

  it('restores requested privacy configuration when restarted during degradation', async () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});
    handler.setQualityTier('privacy');
    backgroundEffectsStore.getState().setEffectiveQualityTier('balanced');
    mockController.start.mockResolvedValue({stop: vi.fn()});

    const result = await handler.applyBackgroundEffect(createMockStream());

    expect(result.applied).toBe(true);
    expect(mockController.start).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        modelPath: SELFIE_MULTICLASS_MODEL_PATH,
        enhancePerformance: false,
      }),
    );
  });

  it('reads preferred effect from storage on init', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects') {
        return JSON.stringify({type: 'virtual', backgroundId: 'bg1'});
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(backgroundEffectsStore.getState().preferredEffect).toEqual({
      type: 'virtual',
      backgroundId: 'bg1',
    });
  });

  it('falls back to default preferred effect when stored value is invalid', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects') {
        return '{invalid-json';
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(backgroundEffectsStore.getState().preferredEffect).toEqual({type: 'none'});
  });

  it('returns false when saving feature flag fails', () => {
    mockStorage.setItem.mockImplementation(() => {
      throw new Error('storage failed');
    });

    const handler = createBackgroundEffectsHandlerForTest(mockController);
    const result = handler.savePerformancePanelEnabledStateInStore(true);

    expect(result).toBe(false);
  });

  it('restores last virtual background ID from storage on init', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects-last-virtual-id') {
        return 'office-1';
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(backgroundEffectsStore.getState().lastVirtualBackgroundId).toBe('office-1');
  });

  it('saves last virtual background ID when a virtual effect is selected', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({type: 'virtual', backgroundId: 'office-2'});

    expect(mockStorage.setItem).toHaveBeenCalledWith('video-background-effects-last-virtual-id', 'office-2');
    expect(backgroundEffectsStore.getState().lastVirtualBackgroundId).toBe('office-2');
  });

  it('does not overwrite last virtual background ID when a non-virtual effect is selected', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setPreferredBackgroundEffect({type: 'virtual', backgroundId: 'office-2'});
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    // lastVirtualBackgroundId in the store should still point to the last virtual one
    expect(backgroundEffectsStore.getState().lastVirtualBackgroundId).toBe('office-2');

    // setItem for the virtual ID key should have been called exactly once — only for the virtual selection, not for blur
    const virtualIdCalls = (mockStorage.setItem as Mock).mock.calls.filter(([key]) => {
      return key === 'video-background-effects-last-virtual-id';
    });
    expect(virtualIdCalls).toHaveLength(1);
    expect(virtualIdCalls[0][1]).toBe('office-2');
  });

  it('writes the requested quality tier to the store even if the controller throws', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);
    mockController.setModelPath.mockImplementation(() => {
      throw new Error('controller failed');
    });

    expect(() => {
      return handler.setQualityTier('performance');
    }).toThrow('controller failed');
    expect(backgroundEffectsStore.getState().qualityTier).toBe('performance');
  });

  it('sets privacy quality by switching to multiclass model and updating store', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setQualityTier('privacy');

    expect(mockController.setModelPath).toHaveBeenCalledWith(SELFIE_MULTICLASS_MODEL_PATH);
    expect(mockController.setEnhancePerformance).toHaveBeenCalledWith(false);
    expect(backgroundEffectsStore.getState().qualityTier).toBe('privacy');
  });

  it('sets balanced quality by switching to segmenter model and updating store', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setQualityTier('balanced');

    expect(mockController.setModelPath).toHaveBeenCalledWith(SELFIE_SEGMENTER_MODEL_PATH);
    expect(mockController.setEnhancePerformance).toHaveBeenCalledWith(false);
    expect(backgroundEffectsStore.getState().qualityTier).toBe('balanced');
  });

  it('sets performance quality by switching to segmenter model, enabling performance enhancement and updating store', () => {
    const handler = createBackgroundEffectsHandlerForTest(mockController);

    handler.setQualityTier('performance');

    expect(mockController.setModelPath).toHaveBeenCalledWith(SELFIE_SEGMENTER_MODEL_PATH);
    expect(mockController.setEnhancePerformance).toHaveBeenCalledWith(true);
    expect(backgroundEffectsStore.getState().qualityTier).toBe('performance');
  });

  it('keeps stored preferred effect when WebGL is available', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects') {
        return JSON.stringify({type: 'blur', level: 'high'});
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(detectCapabilities).toHaveBeenCalled();
    expect(backgroundEffectsStore.getState().preferredEffect).toEqual({
      type: 'blur',
      level: 'high',
    });
  });

  it('falls back to none and persists it when WebGL is unavailable and stored effect is enabled', () => {
    (detectCapabilities as Mock).mockReturnValue({webgl2: false});

    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects') {
        return JSON.stringify({type: 'blur', level: 'high'});
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(backgroundEffectsStore.getState().preferredEffect).toEqual({type: 'none'});
    expect(mockStorage.setItem).toHaveBeenCalledWith('video-background-effects', JSON.stringify({type: 'none'}));
  });

  it('does not persist fallback when WebGL is unavailable but stored effect is already none', () => {
    (detectCapabilities as Mock).mockReturnValue({webgl2: false});

    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects') {
        return JSON.stringify({type: 'none'});
      }
      return null;
    });

    createBackgroundEffectsHandlerForTest(mockController);

    expect(backgroundEffectsStore.getState().preferredEffect).toEqual({type: 'none'});

    const preferredEffectWrites = (mockStorage.setItem as Mock).mock.calls.filter(([key]) => {
      return key === 'video-background-effects';
    });

    expect(preferredEffectWrites).toHaveLength(0);
  });

  it('always enables background effects independently of debug storage', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects-feature-enabled') {
        return 'true';
      }
      return null;
    });

    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    expect(handler.isBackgroundEffectEnabled()).toBe(true);
    expect(backgroundEffectsStore.getState().isPerformancePanelEnabled).toBe(true);
  });

  it('keeps the performance panel disabled when its stored preference is false', () => {
    mockStorage.getItem.mockImplementation((key: string) => {
      if (key === 'video-background-effects-feature-enabled') {
        return 'false';
      }
      return null;
    });

    const handler = createBackgroundEffectsHandlerForTest(mockController);
    handler.setPreferredBackgroundEffect({type: 'blur', level: 'high'});

    expect(handler.isBackgroundEffectEnabled()).toBe(true);
    expect(backgroundEffectsStore.getState().isPerformancePanelEnabled).toBe(false);
  });
});
