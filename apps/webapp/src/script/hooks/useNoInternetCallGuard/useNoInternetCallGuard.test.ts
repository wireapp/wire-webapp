/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import '../../../../test/runnerFixtures/useNoInternetCallGuard.mocks';

import {PrimaryModal} from '../../components/modals/primaryModal';
import type {TranslationKey} from '../../util/localizerUtil/translationTypes';

import {useNoInternetCallGuard} from './useNoInternetCallGuard';

import {useWarningsState} from '../../viewModel/warningsContainer/warningsState';
import {TYPE} from '../../viewModel/warningsContainer/warningsTypes';

function translateForTest(identifier: TranslationKey): string {
  return identifier;
}

const mockedUseWarningsState = useWarningsState as unknown as Mock<() => TYPE[]>;
const noInternetCallGuardCopy = {
  description: 'callNotEstablishedDescription',
  descriptionPoints: [
    'callNotEstablishedDescriptionPoint1',
    'callNotEstablishedDescriptionPoint2',
    'callNotEstablishedDescriptionPoint3',
  ] as [string, string, string],
  title: 'callNotEstablishedTitle',
  translate: translateForTest,
};

describe('useNoInternetCallGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should show modal and not call startCall when warning is NO_INTERNET', () => {
    mockedUseWarningsState.mockReturnValue([TYPE.NO_INTERNET]);
    const {result} = renderHook(() => {
      return useNoInternetCallGuard(noInternetCallGuardCopy);
    });
    const startCall = vi.fn();

    act(() => {
      result.current(startCall);
    });

    expect(PrimaryModal.show).toHaveBeenCalledTimes(1);
    expect(PrimaryModal.show).toHaveBeenCalledWith(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          message: expect.any(Object),
          title: 'callNotEstablishedTitle',
        },
      },
      undefined,
      translateForTest,
    );
    expect(startCall).not.toHaveBeenCalled();
  });

  it('should call startCall when there is no warning', () => {
    mockedUseWarningsState.mockReturnValue([]);
    const {result} = renderHook(() => {
      return useNoInternetCallGuard(noInternetCallGuardCopy);
    });
    const startCall = vi.fn();

    act(() => {
      result.current(startCall);
    });

    expect(startCall).toHaveBeenCalledTimes(1);
    expect(PrimaryModal.show).not.toHaveBeenCalled();
  });

  it('should call startCall when warning is different from NO_INTERNET', () => {
    mockedUseWarningsState.mockReturnValue([TYPE.CONNECTIVITY_RECONNECT]);
    const {result} = renderHook(() => {
      return useNoInternetCallGuard(noInternetCallGuardCopy);
    });
    const startCall = vi.fn();

    act(() => {
      result.current(startCall);
    });

    expect(startCall).toHaveBeenCalledTimes(1);
    expect(PrimaryModal.show).not.toHaveBeenCalled();
  });

  it('should update behavior when warnings change between renders', () => {
    mockedUseWarningsState.mockReturnValue([TYPE.NO_INTERNET]);
    const {result, rerender} = renderHook(() => {
      return useNoInternetCallGuard(noInternetCallGuardCopy);
    });
    const startCall = vi.fn();

    act(() => {
      result.current(startCall);
    });
    expect(startCall).not.toHaveBeenCalled();
    expect(PrimaryModal.show).toHaveBeenCalledTimes(1);

    mockedUseWarningsState.mockReturnValue([]);
    rerender();

    act(() => {
      result.current(startCall);
    });
    expect(startCall).toHaveBeenCalledTimes(1);
  });

  it('should keep the same guard callback when copy values stay the same', () => {
    mockedUseWarningsState.mockReturnValue([]);
    const {result, rerender} = renderHook(
      ({copy}) => {
        return useNoInternetCallGuard(copy);
      },
      {
        initialProps: {copy: noInternetCallGuardCopy},
      },
    );
    const initialGuardCall = result.current;

    rerender({
      copy: {
        description: noInternetCallGuardCopy.description,
        descriptionPoints: [
          noInternetCallGuardCopy.descriptionPoints[0],
          noInternetCallGuardCopy.descriptionPoints[1],
          noInternetCallGuardCopy.descriptionPoints[2],
        ],
        title: noInternetCallGuardCopy.title,
        translate: noInternetCallGuardCopy.translate,
      },
    });

    expect(result.current).toBe(initialGuardCall);
  });

  it('should work with different startCall implementations', () => {
    mockedUseWarningsState.mockReturnValue([]);
    const {result} = renderHook(() => {
      return useNoInternetCallGuard(noInternetCallGuardCopy);
    });
    const startAudio = vi.fn();
    const startVideo = vi.fn();

    act(() => {
      result.current(startAudio);
    });
    act(() => {
      result.current(startVideo);
    });

    expect(startAudio).toHaveBeenCalledTimes(1);
    expect(startVideo).toHaveBeenCalledTimes(1);
  });
});
