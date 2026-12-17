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

import '../../../../test/vitest/reactCleanupTestSetup';

import '../../../../test/vitest/webappLegacyTestSetup';

import {act, renderHook} from '@testing-library/react';

import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {backgroundEffectsStore} from '../../repositories/media/useBackgroundEffectsStore';

import {useShowLoadingOverlay} from './useShowLoadingOverlay';

const createMediaStream = (): MediaStream => {
  return {
    getVideoTracks: vi.fn(() => {
      return [];
    }),
  } as unknown as MediaStream;
};

type CreateProcessedVideoStreamResult = {stream: MediaStream; release: Mock};
const createProcessedVideoStream = (stream: MediaStream): CreateProcessedVideoStreamResult => {
  return {
    stream,
    release: vi.fn(),
  };
};

describe('useShowLoadingOverlay', () => {
  beforeEach(() => {
    backgroundEffectsStore.setState({
      isInitializing: false,
    });
  });

  it('should show loading overlay when background effect is initializing', () => {
    backgroundEffectsStore.setState({
      isInitializing: true,
    });

    const {result} = renderHook(() => {
      return useShowLoadingOverlay(true, false, undefined);
    });

    expect(result.current.showLoadingOverlay).toBe(true);
  });

  it('should hide loading overlay when background effect is done initializing', () => {
    const {result} = renderHook(() => {
      return useShowLoadingOverlay(true, false, undefined);
    });

    expect(result.current.showLoadingOverlay).toBe(false);
  });

  it('should show loading overlay while video is loading', () => {
    const processedVideoStream = createProcessedVideoStream(createMediaStream());

    const {result} = renderHook(() => {
      return useShowLoadingOverlay(true, true, processedVideoStream);
    });

    expect(result.current.showLoadingOverlay).toBe(true);
  });

  it('should show loading overlay while raw video is loading when background effects are disabled', () => {
    const {result} = renderHook(() => {
      return useShowLoadingOverlay(true, true, undefined);
    });

    expect(result.current.showLoadingOverlay).toBe(true);

    act(() => {
      result.current.onVideoCanPlay();
    });

    expect(result.current.showLoadingOverlay).toBe(false);
  });

  it('should hide loading overlay when video is ready', () => {
    const processedVideoStream = createProcessedVideoStream(createMediaStream());

    const {result} = renderHook(() => {
      return useShowLoadingOverlay(true, true, processedVideoStream);
    });

    act(() => {
      result.current.onVideoCanPlay();
    });

    expect(result.current.showLoadingOverlay).toBe(false);
  });

  it('should not show overlay for non-self participants', () => {
    backgroundEffectsStore.setState({
      isInitializing: true,
    });

    const processedVideoStream = createProcessedVideoStream(createMediaStream());

    const {result} = renderHook(() => {
      return useShowLoadingOverlay(false, true, processedVideoStream);
    });

    expect(result.current.showLoadingOverlay).toBe(false);
  });
});
