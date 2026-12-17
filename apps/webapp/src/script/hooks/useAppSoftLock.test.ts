/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../../test/vitest/reactCleanupTestSetup';

import '../../../test/vitest/webappLegacyTestSetup';

import {renderHook, waitFor} from '@testing-library/react';
import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import '../../../test/runnerFixtures/useAppSoftLock.mocks';

import {CallingRepository} from '../repositories/calling/callingRepository';
import {NotificationRepository} from '../repositories/notification/notificationRepository';

import {useAppSoftLock} from './useAppSoftLock';

import {E2EIHandler} from '../e2eIdentity/e2eIdentityEnrollment';
import {isFreshMLSSelfClient} from '../e2eIdentity/e2eIdentityVerification';

const isFreshMLSSelfClientMock = isFreshMLSSelfClient as Mock<typeof isFreshMLSSelfClient>;
const E2EIHandlerMock = E2EIHandler as unknown as {readonly getInstance: Mock<typeof E2EIHandler.getInstance>};

describe('useAppSoftLock', () => {
  const callingRepository = {setSoftLock: vi.fn()} as unknown as CallingRepository;
  const notificationRepository = {setSoftLock: vi.fn()} as unknown as NotificationRepository;

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('should not do anything if e2ei is not enabled', () => {
    E2EIHandlerMock.getInstance.mockReturnValue({
      isE2EIEnabled: vi.fn(() => {
        return false;
      }),
      on: vi.fn(),
      off: vi.fn(),
    } as any);
    const {result} = renderHook(() => {
      return useAppSoftLock(callingRepository, notificationRepository);
    });
    expect(result.current).toEqual({softLockEnabled: false});
    expect(callingRepository.setSoftLock).not.toHaveBeenCalledWith(true);
    expect(notificationRepository.setSoftLock).not.toHaveBeenCalledWith(true);
  });

  it('should set soft lock to true if the user has used up the entire grace period', async () => {
    E2EIHandlerMock.getInstance.mockReturnValue({
      isE2EIEnabled: vi.fn(() => {
        return true;
      }),
      on: vi.fn((eventName, callback) => {
        return callback({status: 'locked'});
      }),
      off: vi.fn(),
    } as any);

    const {result} = renderHook(() => {
      return useAppSoftLock(callingRepository, notificationRepository);
    });

    await waitFor(() => {
      expect(result.current.softLockEnabled).toBe(true);
      expect(callingRepository.setSoftLock).toHaveBeenCalledWith(true);
      expect(notificationRepository.setSoftLock).toHaveBeenCalledWith(true);
    });
  });

  it('should set softLock if the device is a fresh new device', async () => {
    isFreshMLSSelfClientMock.mockResolvedValue(true);
    E2EIHandlerMock.getInstance.mockReturnValue({
      isE2EIEnabled: vi.fn(() => {
        return true;
      }),
      on: vi.fn((eventName, callback) => {
        return callback({status: 'valid'});
      }),
      off: vi.fn(),
    } as any);

    const {result} = renderHook(() => {
      return useAppSoftLock(callingRepository, notificationRepository);
    });

    await waitFor(() => {
      expect(result.current.softLockEnabled).toBe(false);
      expect(callingRepository.setSoftLock).toHaveBeenCalledWith(false);
      expect(notificationRepository.setSoftLock).toHaveBeenCalledWith(false);
    });
  });
});
