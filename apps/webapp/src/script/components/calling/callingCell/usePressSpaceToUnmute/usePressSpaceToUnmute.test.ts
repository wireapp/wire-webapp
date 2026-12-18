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

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {renderHook} from '@testing-library/react';
import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import '../../../../../../test/runnerFixtures/usePressSpaceToUnmute.mocks';

import {useAppNotification} from '../../../appNotification/appNotification';
import {useActiveWindowState} from '../../../../hooks/useActiveWindow';
import {useKeyPressAndHold} from '../../../../hooks/useKeyPressAndHold/useKeyPressAndHold';
import {CallingViewMode, CallState} from '../../../../repositories/calling/callState';

import {usePressSpaceToUnmute} from './usePressSpaceToUnmute';

describe('usePressSpaceToUnmute', () => {
  const notificationMessage = 'videoCallParticipantPressSpaceToUnmuteNotification';
  const mockToggleMute = vi.fn();
  const mockIsMuted = vi.fn();
  const mockMicOnNotification = {
    show: vi.fn(),
    close: vi.fn(),
  };

  const defaultCallState = {
    joinedCall: () => {
      return true;
    },
    viewMode: () => {
      return CallingViewMode.FULL_SCREEN;
    },
    detachedWindow: (): Window | null => {
      return null;
    },
  } as unknown as CallState;

  beforeEach(() => {
    vi.clearAllMocks();

    (useAppNotification as Mock).mockReturnValue(mockMicOnNotification);
  });

  it("doesn't set up key press handler when not enabled", () => {
    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: defaultCallState,
        toggleMute: mockToggleMute,
        isMuted: () => {
          return true;
        },
        enabled: false,
        notificationMessage,
      });
    });

    expect(useKeyPressAndHold).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: false,
      }),
    );
  });

  it("doesn't set up key press handler when not in call", () => {
    const callStateNotInCall = {
      ...defaultCallState,
      joinedCall: () => {
        return false;
      },
    } as unknown as CallState;

    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: callStateNotInCall,
        toggleMute: mockToggleMute,
        isMuted: () => {
          return true;
        },
        enabled: true,
        notificationMessage,
      });
    });

    expect(useKeyPressAndHold).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: false,
      }),
    );
  });

  it('handles space key press when muted', () => {
    mockIsMuted.mockReturnValue(true);

    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: defaultCallState,
        toggleMute: mockToggleMute,
        isMuted: mockIsMuted,
        enabled: true,
        notificationMessage,
      });
    });

    const onHoldCallback = (useKeyPressAndHold as Mock).mock.calls[0][0].onHold;

    onHoldCallback();

    expect(mockIsMuted).toHaveBeenCalled();
    expect(mockToggleMute).toHaveBeenCalledWith(false);
    expect(mockMicOnNotification.show).toHaveBeenCalled();
  });

  it("doesn't unmute when already unmuted on space key press", () => {
    mockIsMuted.mockReturnValue(false);

    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: defaultCallState,
        toggleMute: mockToggleMute,
        isMuted: mockIsMuted,
        enabled: true,
        notificationMessage,
      });
    });

    const onHoldCallback = (useKeyPressAndHold as Mock).mock.calls[0][0].onHold;

    onHoldCallback();

    expect(mockIsMuted).toHaveBeenCalled();
    expect(mockToggleMute).not.toHaveBeenCalled();
    expect(mockMicOnNotification.show).not.toHaveBeenCalled();
  });

  it('mutes on key release', () => {
    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: defaultCallState,
        toggleMute: mockToggleMute,
        isMuted: () => {
          return true;
        },
        enabled: true,
        notificationMessage,
      });
    });

    const onReleaseCallback = (useKeyPressAndHold as Mock).mock.calls[0][0].onRelease;

    onReleaseCallback();

    expect(mockToggleMute).toHaveBeenCalledWith(true);
    expect(mockMicOnNotification.close).toHaveBeenCalled();
  });

  it('works with detached window view', () => {
    const mockActiveWindow = window;

    const detachedCallState = {
      ...defaultCallState,
      viewMode: () => {
        return CallingViewMode.DETACHED_WINDOW;
      },
      detachedWindow: () => {
        return mockActiveWindow;
      },
    } as unknown as CallState;

    const activeWindowState = useActiveWindowState.getState();
    const getActiveWindowStateMock = useActiveWindowState.getState as Mock<typeof useActiveWindowState.getState>;
    getActiveWindowStateMock.mockReturnValueOnce({...activeWindowState, activeWindow: mockActiveWindow});

    renderHook(() => {
      return usePressSpaceToUnmute({
        callState: detachedCallState,
        toggleMute: mockToggleMute,
        isMuted: () => {
          return true;
        },
        enabled: true,
        notificationMessage,
      });
    });

    expect(useKeyPressAndHold).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
        activeWindow: mockActiveWindow,
      }),
    );
  });
});
