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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {AppPermissionState} from '../notification/appPermissionState';
import {BrowserPermissionStatus} from './browserPermissionStatus';
import {getPermissionState, setPermissionState, getPermissionStates, initializePermissions} from './permissionHandlers';
import {PermissionType} from './permissionType';

import {permissionsStore} from './permissions.store';
import {normalizePermissionState} from './permissions.types';

// Mock the NotificationRepository for integration testing
class MockNotificationRepository {
  constructor() {}

  updatePermissionState(permissionState: string): boolean | undefined {
    const normalizedState = normalizePermissionState(permissionState as NotificationPermission);
    setPermissionState(PermissionType.NOTIFICATIONS, normalizedState);
    return this.checkPermissionState();
  }

  checkPermissionState(): boolean | undefined {
    const permissionState = getPermissionState(PermissionType.NOTIFICATIONS);
    switch (permissionState) {
      case BrowserPermissionStatus.GRANTED:
        return true;
      case AppPermissionState.IGNORED:
      case AppPermissionState.UNSUPPORTED:
      case BrowserPermissionStatus.DENIED:
        return false;
      default:
        return undefined;
    }
  }
}

describe('Permission System Integration', () => {
  let notificationRepository: MockNotificationRepository;
  let originalPermissionsDescriptor: PropertyDescriptor | undefined;
  let originalPermissionsState: ReturnType<typeof permissionsStore.getState> | undefined;

  beforeEach(() => {
    originalPermissionsDescriptor = Object.getOwnPropertyDescriptor(navigator, 'permissions');
    originalPermissionsState = permissionsStore.getState();

    // Reset permissions store before each test
    permissionsStore.getState().setPermissionState(PermissionType.CAMERA, BrowserPermissionStatus.PROMPT);
    permissionsStore.getState().setPermissionState(PermissionType.GEO_LOCATION, BrowserPermissionStatus.PROMPT);
    permissionsStore.getState().setPermissionState(PermissionType.MICROPHONE, BrowserPermissionStatus.PROMPT);
    permissionsStore.getState().setPermissionState(PermissionType.NOTIFICATIONS, BrowserPermissionStatus.PROMPT);

    notificationRepository = new MockNotificationRepository();
  });

  afterEach(() => {
    try {
      vi.restoreAllMocks();
    } finally {
      try {
        if (originalPermissionsDescriptor === undefined) {
          Reflect.deleteProperty(navigator, 'permissions');
        } else {
          Object.defineProperty(navigator, 'permissions', originalPermissionsDescriptor);
        }
      } finally {
        if (originalPermissionsState !== undefined) {
          permissionsStore.setState(originalPermissionsState, true);
        }
      }
    }
  });

  describe('Permission Handlers and NotificationRepository integration', () => {
    it('should work together for notification permissions', () => {
      // Test initial state
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.PROMPT);
      expect(notificationRepository.checkPermissionState()).toBe(undefined);

      // Test granting permission via NotificationRepository
      const result = notificationRepository.updatePermissionState('granted');
      expect(result).toBe(true);
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.GRANTED);

      // Test denying permission
      notificationRepository.updatePermissionState('denied');
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.DENIED);
      expect(notificationRepository.checkPermissionState()).toBe(false);
    });

    it('should handle browser notification permission normalization', () => {
      // Test browser's "default" permission maps to "prompt"
      notificationRepository.updatePermissionState('default');
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.PROMPT);

      // Test other browser permission values
      notificationRepository.updatePermissionState('granted');
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.GRANTED);

      notificationRepository.updatePermissionState('denied');
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.DENIED);
    });

    it('should handle Wire-specific permission states', () => {
      // Test setting Wire-specific states
      setPermissionState(PermissionType.NOTIFICATIONS, AppPermissionState.IGNORED);
      expect(notificationRepository.checkPermissionState()).toBe(false);

      setPermissionState(PermissionType.NOTIFICATIONS, AppPermissionState.UNSUPPORTED);
      expect(notificationRepository.checkPermissionState()).toBe(false);
    });
  });

  describe('Multiple permission types coordination', () => {
    it('should manage different permission types independently', () => {
      // Set different states for different permissions
      setPermissionState(PermissionType.CAMERA, BrowserPermissionStatus.GRANTED);
      setPermissionState(PermissionType.MICROPHONE, BrowserPermissionStatus.DENIED);
      setPermissionState(PermissionType.NOTIFICATIONS, BrowserPermissionStatus.PROMPT);
      setPermissionState(PermissionType.GEO_LOCATION, AppPermissionState.UNSUPPORTED);

      // Verify independence
      expect(getPermissionState(PermissionType.CAMERA)).toBe(BrowserPermissionStatus.GRANTED);
      expect(getPermissionState(PermissionType.MICROPHONE)).toBe(BrowserPermissionStatus.DENIED);
      expect(getPermissionState(PermissionType.NOTIFICATIONS)).toBe(BrowserPermissionStatus.PROMPT);
      expect(getPermissionState(PermissionType.GEO_LOCATION)).toBe(AppPermissionState.UNSUPPORTED);

      // Verify getPermissionStates works correctly
      const allStates = getPermissionStates(Object.values(PermissionType));
      expect(allStates).toEqual([
        {state: BrowserPermissionStatus.GRANTED, type: PermissionType.CAMERA},
        {state: AppPermissionState.UNSUPPORTED, type: PermissionType.GEO_LOCATION},
        {state: BrowserPermissionStatus.DENIED, type: PermissionType.MICROPHONE},
        {state: BrowserPermissionStatus.PROMPT, type: PermissionType.NOTIFICATIONS},
      ]);
    });
  });

  describe('Store persistence and reactivity', () => {
    it('should maintain state consistency across different calls', () => {
      // Set a state via function call
      setPermissionState(PermissionType.CAMERA, BrowserPermissionStatus.GRANTED);

      // Verify state is maintained when accessed from different functions
      expect(getPermissionState(PermissionType.CAMERA)).toBe(BrowserPermissionStatus.GRANTED);

      // Check state from store directly
      expect(permissionsStore.getState().getPermissionState(PermissionType.CAMERA)).toBe(
        BrowserPermissionStatus.GRANTED,
      );
    });

    it('should notify of state changes', () => {
      const subscriber = vi.fn();
      const unsubscribe = permissionsStore.subscribe(subscriber);

      try {
        // Change state
        setPermissionState(PermissionType.MICROPHONE, BrowserPermissionStatus.DENIED);

        // Should notify subscriber
        expect(subscriber).toHaveBeenCalled();
      } finally {
        unsubscribe();
      }
    });
  });

  describe('Error handling and edge cases', () => {
    it('should handle invalid permission types gracefully', () => {
      // This should not throw but return empty array for invalid types
      const result = getPermissionStates(['invalid-permission' as PermissionType]);
      expect(result).toEqual([]);
    });

    it('should handle permission state transitions correctly', () => {
      const permissionType = PermissionType.CAMERA;

      // Test all possible state transitions
      const states = [
        BrowserPermissionStatus.PROMPT,
        BrowserPermissionStatus.GRANTED,
        BrowserPermissionStatus.DENIED,
        AppPermissionState.IGNORED,
        AppPermissionState.UNSUPPORTED,
      ];

      states.forEach(state => {
        setPermissionState(permissionType, state);
        expect(getPermissionState(permissionType)).toBe(state);
      });
    });

    it('should handle browser permission API failures', async () => {
      const queryPermission = vi.fn().mockRejectedValue(new Error('Permission API not supported'));
      Object.defineProperty(navigator, 'permissions', {
        ...(originalPermissionsDescriptor ?? {configurable: true, writable: true}),
        value: {query: queryPermission},
      });

      await initializePermissions();

      expect(queryPermission).toHaveBeenCalledTimes(Object.values(PermissionType).length * 2);

      // Should maintain default states when API fails
      Object.values(PermissionType).forEach(permissionType => {
        expect(getPermissionState(permissionType)).toBe(BrowserPermissionStatus.PROMPT);
      });
    });
  });
});
