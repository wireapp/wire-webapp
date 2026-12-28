/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, type Mock, type MockInstance, vi} from 'vitest';
import {amplify} from 'amplify';
import {Maybe} from 'true-myth';

import {WebAppEvents} from '../../webAppEvents';

import {useTypingIndicatorState} from '../../components/inputBar/typingIndicator/useTypingIndicatorState/useTypingIndicatorState';
import {CacheRepository} from '../cache/cacheRepository';
import {ClientRepository} from '../client/clientRepository';
import type {ConversationRepository} from '../conversation/conversationRepository';
import type {Conversation} from '../entity/conversation';
import {User} from '../entity/user/user';
import type {EventRepository} from '../event/eventRepository';
import {StorageKey} from '../storage/storageKey';
import type {StorageRepository} from '../storage/storageRepository';
import type {UserRepository} from '../user/userRepository';

import {LifeCycleRepository, doSimpleRedirect, type LifeCycleDependencies} from './lifeCycleRepository';

import {SIGN_OUT_REASON} from '../../auth/signOutReason';
import {URLParameter} from '../../auth/urlParameter';
import {BaseError} from '../../error/baseError';
import {ClientError} from '../../error/clientError';
import {externalUrl} from '../../externalRoute';
import * as browserLocationModule from '../../navigation/browserLocation';
import type {Outbox} from '../../outbox/types';
import {translateForTest} from '../../util/test/translateForTest';

const createMockDependencies = (): LifeCycleDependencies => {
  return {
    cleanupAccountLogs: vi.fn(),
    clientRepository: {
      isCurrentClientPermanent: vi.fn(),
      constructCookieLabelKey: vi.fn(),
    } as unknown as ClientRepository,
    conversationRepository: {
      getActiveConversation: vi.fn(),
      sendTypingStop: vi.fn(),
    } as unknown as ConversationRepository,
    eventRepository: {
      disconnectWebSocket: vi.fn(),
    } as unknown as EventRepository,
    storageRepository: {
      deleteDatabase: vi.fn(),
    } as unknown as StorageRepository,
    userRepository: {
      userState: {
        self: vi.fn(),
      },
    } as unknown as UserRepository,
    core: {
      logout: vi.fn(),
    } as any,
  };
};

describe('LifeCycleRepository', () => {
  let lifeCycleRepository: LifeCycleRepository;
  let mockDependencies: LifeCycleDependencies;
  let mockUser: any;
  let mockConversation: Partial<Conversation>;
  let replaceLocationMock: MockInstance<typeof browserLocationModule.replaceBrowserLocation>;

  const originalNavigator = window.navigator;
  const originalLocalStorage = window.localStorage;
  const originalAmplifyStore = amplify.store;
  const originalAmplifyPublish = amplify.publish;
  const originalWebsiteUrl = externalUrl.website;
  const originalTypingIndicatorGetState = useTypingIndicatorState.getState;
  const originalStorageMethods = {
    clear: Storage.prototype.clear,
    getItem: Storage.prototype.getItem,
    setItem: Storage.prototype.setItem,
  };
  const setWindowLocation = (url: string): void => {
    window.history.replaceState({}, '', url);
  };

  beforeEach(() => {
    mockDependencies = createMockDependencies();
    lifeCycleRepository = new LifeCycleRepository(mockDependencies);

    mockUser = {
      email: vi.fn().mockReturnValue('test@example.com'),
      isTemporaryGuest: vi.fn().mockReturnValue(false),
    };

    mockConversation = {
      id: 'conversation-id',
    };

    setWindowLocation('/?param=value#/test');
    replaceLocationMock = vi.spyOn(browserLocationModule, 'replaceBrowserLocation').mockImplementation(() => {
      return undefined;
    });

    Object.defineProperty(window, 'navigator', {
      writable: true,
      value: {
        ...originalNavigator,
        onLine: true,
      },
    });

    Storage.prototype.setItem = vi.fn();
    Storage.prototype.getItem = vi.fn();
    Storage.prototype.clear = vi.fn();

    (amplify as any).store = vi.fn().mockReturnValue({});
    (amplify as any).publish = vi.fn();

    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setWindowLocation('/');
    Object.defineProperty(window, 'navigator', {
      writable: true,
      value: originalNavigator,
    });
    Object.defineProperty(window, 'localStorage', {
      writable: true,
      value: originalLocalStorage,
    });
    (amplify as any).store = originalAmplifyStore;
    (amplify as any).publish = originalAmplifyPublish;
    externalUrl.website = originalWebsiteUrl;
    (useTypingIndicatorState as any).getState = originalTypingIndicatorGetState;
    Storage.prototype.clear = originalStorageMethods.clear;
    Storage.prototype.getItem = originalStorageMethods.getItem;
    Storage.prototype.setItem = originalStorageMethods.setItem;

    lifeCycleRepository.resetLogoutState();
  });

  describe('redirectToLogin', () => {
    it('should call doSimpleRedirect for regular users', () => {
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.USER_REQUESTED);

      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/?param=value');
    });

    it('should save redirect hash for user profiles when not signed in', () => {
      setWindowLocation('/?param=value#/user/123');
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.NOT_SIGNED_IN);

      expect(localStorage.setItem).toHaveBeenCalledWith('LOGIN_REDIRECT_KEY', '#/user/123');
    });

    it('should add reason parameter for immediate sign out reasons', () => {
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.SESSION_EXPIRED);

      expect(replaceLocationMock).toHaveBeenCalledWith(
        `/auth/?param=value&${URLParameter.REASON}=${SIGN_OUT_REASON.SESSION_EXPIRED}`,
      );
    });

    it('should not add reason parameter for non-immediate sign out reasons', () => {
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.USER_REQUESTED);

      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/?param=value');
    });
  });

  describe('redirectToLogin additional tests', () => {
    it('should redirect to website for temporary guest leaving', () => {
      const websiteUrl = 'https://wire.com';
      (externalUrl as any).website = websiteUrl;

      const guestUser = {
        ...mockUser,
        isTemporaryGuest: vi.fn().mockReturnValue(true),
      };
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(guestUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.SESSION_EXPIRED);

      expect(replaceLocationMock).toHaveBeenCalledWith(websiteUrl);
    });

    it('should use doSimpleRedirect if no website URL for guest', () => {
      (externalUrl as any).website = undefined;

      const guestUser = {
        ...mockUser,
        isTemporaryGuest: vi.fn().mockReturnValue(true),
      };
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(guestUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.SESSION_EXPIRED);

      expect(replaceLocationMock).toHaveBeenCalledWith(
        `/auth/?param=value&${URLParameter.REASON}=${SIGN_OUT_REASON.SESSION_EXPIRED}`,
      );
    });

    it('should use doSimpleRedirect for non-guest users', () => {
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.USER_REQUESTED);

      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/?param=value');
    });

    it('should use doSimpleRedirect for non-temporary guest reasons', () => {
      const guestUser = {
        ...mockUser,
        isTemporaryGuest: vi.fn().mockReturnValue(true),
      };
      (mockDependencies.userRepository as any).userState.self.mockReturnValue(guestUser);

      lifeCycleRepository.redirectToLogin(SIGN_OUT_REASON.CLIENT_REMOVED);

      expect(replaceLocationMock).toHaveBeenCalledWith(
        `/auth/?param=value&${URLParameter.REASON}=${SIGN_OUT_REASON.CLIENT_REMOVED}`,
      );
    });
  });

  describe('logout', () => {
    it.each(
      Object.values(SIGN_OUT_REASON).flatMap(reason => {
        return [
          {reason, clearAllData: true, deletesLogs: true},
          {reason, clearAllData: false, deletesLogs: false},
        ];
      }),
    )('follows the clear-data contract for $reason (clear: $clearAllData)', async options => {
      const {reason, clearAllData, deletesLogs} = options;
      const qualifiedId = {domain: 'example.com', id: 'current-account'};
      const user = new User(qualifiedId.id, qualifiedId.domain, translateForTest);
      vi.spyOn(mockDependencies.userRepository['userState'], 'self').mockReturnValue(user);

      await lifeCycleRepository.logout(reason, clearAllData);

      expect(mockDependencies.cleanupAccountLogs).toHaveBeenCalledTimes(deletesLogs ? 1 : 0);
      if (deletesLogs) {
        expect(mockDependencies.cleanupAccountLogs).toHaveBeenCalledWith(Maybe.just(qualifiedId));
      }
    });

    it('passes Nothing when account identity is missing and continues logout', async () => {
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

      expect(mockDependencies.cleanupAccountLogs).toHaveBeenCalledWith(Maybe.nothing());
      expect(mockDependencies.core.logout).toHaveBeenCalled();
      expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalled();
    });

    it('awaits account log cleanup before core logout and redirect, ignoring concurrent requests', async () => {
      const cleanup = Promise.withResolvers<void>();
      vi.spyOn(mockDependencies, 'cleanupAccountLogs').mockReturnValue(cleanup.promise);
      const logout = lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);
      expect(mockDependencies.cleanupAccountLogs).toHaveBeenCalledTimes(1);
      expect(mockDependencies.core.logout).not.toHaveBeenCalled();
      expect(lifeCycleRepository.redirectToLogin).not.toHaveBeenCalled();
      cleanup.resolve();
      await logout;
      expect(mockDependencies.core.logout).toHaveBeenCalled();
      expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalled();
    });

    it('cleans logs while offline without waiting for backend logout', async () => {
      Object.defineProperty(navigator, 'onLine', {value: false, configurable: true});
      const subscribe = vi.spyOn(window, 'addEventListener').mockImplementation(() => {
        return undefined;
      });
      try {
        await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);
        expect(mockDependencies.cleanupAccountLogs).toHaveBeenCalledTimes(1);
        expect(mockDependencies.core.logout).not.toHaveBeenCalled();
      } finally {
        subscribe.mockRestore();
      }
    });

    it('continues logout when account log cleanup fails', async () => {
      vi.spyOn(mockDependencies, 'cleanupAccountLogs').mockRejectedValue(new Error('Storage denied'));
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);
      expect(mockDependencies.core.logout).toHaveBeenCalled();
      expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalled();
    });

    beforeEach(() => {
      vi.spyOn(lifeCycleRepository, 'redirectToLogin').mockImplementation(() => {
        return undefined;
      });
      vi.spyOn(CacheRepository, 'clearLocalStorage').mockReturnValue(['key1', 'key2']);

      (useTypingIndicatorState as any).getState = vi.fn().mockReturnValue({
        clearTypingUsers: vi.fn(),
      });

      (mockDependencies.userRepository as any).userState.self.mockReturnValue(mockUser);
      (mockDependencies.clientRepository.constructCookieLabelKey as Mock).mockReturnValue('cookie-key');
    });

    it.each([true, false])('completes logout without an email (clear data: %s)', async shouldClearAllData => {
      const user = new User('user-without-email', '', translateForTest);
      (mockDependencies.userRepository['userState'].self as unknown as Mock).mockReturnValue(user);
      Object.assign(mockDependencies.clientRepository, {
        loadCurrentClientType: vi.fn(),
        selfUser: () => {
          return user;
        },
      });
      (mockDependencies.clientRepository.constructCookieLabelKey as Mock).mockImplementation(login => {
        return ClientRepository.prototype.constructCookieLabelKey.call(mockDependencies.clientRepository, login);
      });

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, shouldClearAllData);

      expect(mockDependencies.core.logout).toHaveBeenCalledWith({
        clearAllData: shouldClearAllData,
        clearCryptoData: false,
      });
      expect(mockDependencies.storageRepository.deleteDatabase).toHaveBeenCalledTimes(shouldClearAllData ? 1 : 0);
      expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalledWith(SIGN_OUT_REASON.USER_REQUESTED);
    });

    it('should prevent multiple simultaneous logout calls', async () => {
      lifeCycleRepository['isCurrentlyLoggingOut'] = true;

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect((amplify as any).publish).not.toHaveBeenCalled();
    });

    it('should send typing stop for active conversation', async () => {
      (mockDependencies.conversationRepository.getActiveConversation as Mock).mockReturnValue(mockConversation);

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(mockDependencies.conversationRepository.sendTypingStop).toHaveBeenCalledWith(mockConversation);
    });

    it('should stop the outbox after the websocket disconnects', async () => {
      const calls: string[] = [];
      (mockDependencies.eventRepository.disconnectWebSocket as Mock).mockImplementation(() => {
        calls.push('disconnectWebSocket');
      });
      const stop = vi.fn().mockImplementation(async () => {
        calls.push('stop');
      });
      mockDependencies.outbox = {stop} as unknown as Outbox;
      lifeCycleRepository = new LifeCycleRepository(mockDependencies);

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(calls).toEqual(['disconnectWebSocket', 'stop']);
    });

    it('should log out without an outbox', async () => {
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(mockDependencies.eventRepository.disconnectWebSocket).toHaveBeenCalled();
    });

    it('should handle typing stop failure gracefully', async () => {
      (mockDependencies.conversationRepository.getActiveConversation as Mock).mockReturnValue(mockConversation);
      (mockDependencies.conversationRepository.sendTypingStop as Mock).mockRejectedValue(new Error('Network error'));

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(mockDependencies.eventRepository.disconnectWebSocket).toHaveBeenCalled();
    });

    describe('data deletion scenarios', () => {
      describe('localStorage handling', () => {
        it('should preserve SHOW_LOGIN key when not clearing data', async () => {
          (mockDependencies.clientRepository.isCurrentClientPermanent as Mock).mockReturnValue(true);

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.arrayContaining([StorageKey.AUTH.SHOW_LOGIN, StorageKey.AUTH.PERSIST]),
          );
        });

        it('should preserve SHOW_LOGIN but not PERSIST for temporary clients', async () => {
          (mockDependencies.clientRepository.isCurrentClientPermanent as Mock).mockReturnValue(false);

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.arrayContaining([StorageKey.AUTH.SHOW_LOGIN]),
          );
          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.not.arrayContaining([StorageKey.AUTH.PERSIST]),
          );
        });

        it('should handle CLIENT_NOT_SET error when checking permanent client', async () => {
          const clientError = new ClientError(ClientError.TYPE.CLIENT_NOT_SET, 'No client set');
          (mockDependencies.clientRepository.isCurrentClientPermanent as Mock).mockImplementation(() => {
            throw clientError;
          });

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.arrayContaining([StorageKey.AUTH.SHOW_LOGIN]),
          );
          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.not.arrayContaining([StorageKey.AUTH.PERSIST]),
          );
        });

        it('should preserve conversation input for session expired', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            true,
            expect.arrayContaining([StorageKey.AUTH.SHOW_LOGIN]),
          );
        });

        it('should preserve cookie labels when not clearing data', async () => {
          const amplifyStoreData = {
            'some-key': 'value',
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key': 'user-cookie',
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.other': 'other-cookie',
            'unrelated-key': 'unrelated',
          };
          (amplify as any).store = vi.fn().mockReturnValue(amplifyStoreData);
          (mockDependencies.clientRepository.constructCookieLabelKey as Mock).mockReturnValue(
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key',
          );

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.arrayContaining([
              StorageKey.AUTH.SHOW_LOGIN,
              'z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key',
              'z.storage.StorageKey.AUTH.COOKIE_LABEL.other',
            ]),
          );
        });

        it('should delete cookie labels when clearing data', async () => {
          const amplifyStoreData = {
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key': 'user-cookie',
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.other': 'other-cookie',
          };
          (amplify as any).store = vi.fn().mockReturnValue(amplifyStoreData);
          (mockDependencies.clientRepository.constructCookieLabelKey as Mock).mockReturnValue(
            'z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key',
          );

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.arrayContaining([StorageKey.AUTH.SHOW_LOGIN, 'z.storage.StorageKey.AUTH.COOKIE_LABEL.other']),
          );
          expect(CacheRepository.clearLocalStorage).toHaveBeenCalledWith(
            false,
            expect.not.arrayContaining(['z.storage.StorageKey.AUTH.COOKIE_LABEL.cookie-key']),
          );
        });
      });

      describe('core.logout parameter scenarios', () => {
        it('should NOT call clearAllData or clearCryptoData for normal logout', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(localStorage.clear).not.toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: false,
            clearCryptoData: false,
          });
        });

        it('should NOT call clearAllData or clearCryptoData for session expired', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);

          expect(localStorage.clear).not.toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: false,
            clearCryptoData: false,
          });
        });

        it('should call clearAllData when user requests data wipe', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: true,
            clearCryptoData: false,
          });
        });

        it('should call clearAllData for CLIENT_REMOVED (without clearData)', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.CLIENT_REMOVED, false);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: true,
            clearCryptoData: false,
          });
        });

        it('should call clearAllData for CLIENT_REMOVED (with clearData)', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.CLIENT_REMOVED, true);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: true,
            clearCryptoData: false,
          });
        });

        it('should call clearCryptoData and keep the history for MLS_CLIENT_MISMATCH (without clearData)', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.MLS_CLIENT_MISMATCH, false);

          expect(localStorage.clear).not.toHaveBeenCalled();
          expect(mockDependencies.storageRepository.deleteDatabase).not.toHaveBeenCalled();
          expect(amplify.publish).toHaveBeenCalledWith(WebAppEvents.LIFECYCLE.SIGNED_OUT, false);
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: false,
            clearCryptoData: true,
          });
        });

        it('should prioritize clearCryptoData for MLS_CLIENT_MISMATCH even with clearData', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.MLS_CLIENT_MISMATCH, true);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: false,
            clearCryptoData: true,
          });
        });

        it('should call clearAllData for ACCOUNT_DELETED', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.ACCOUNT_DELETED, false);

          expect(localStorage.clear).not.toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: false,
            clearCryptoData: false,
          });
        });

        it('should call clearAllData for ACCOUNT_DELETED with clearData', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.ACCOUNT_DELETED, true);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: true,
            clearCryptoData: false,
          });
        });

        it('should call clearAllData for NO_APP_CONFIG with clearData', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.NO_APP_CONFIG, true);

          expect(localStorage.clear).toHaveBeenCalled();
          expect(mockDependencies.core.logout).toHaveBeenCalledWith({
            clearAllData: true,
            clearCryptoData: false,
          });
        });
      });

      describe('database deletion', () => {
        it('should delete database when clearing data', async () => {
          (mockDependencies.storageRepository.deleteDatabase as Mock).mockResolvedValue(undefined);

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

          expect(mockDependencies.storageRepository.deleteDatabase).toHaveBeenCalled();
        });

        it('should handle database deletion failure gracefully', async () => {
          (mockDependencies.storageRepository.deleteDatabase as Mock).mockRejectedValue(
            new Error('Database deletion failed'),
          );

          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

          expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalledWith(SIGN_OUT_REASON.USER_REQUESTED);
        });

        it('should not delete database when not clearing data', async () => {
          await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

          expect(mockDependencies.storageRepository.deleteDatabase).not.toHaveBeenCalled();
        });
      });
    });

    describe('logout flow control', () => {
      it('should execute immediate logout for immediate sign out reasons', async () => {
        await lifeCycleRepository.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);

        expect((amplify as any).publish).toHaveBeenCalledWith(WebAppEvents.LIFECYCLE.SIGNED_OUT, false);
        expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalledWith(SIGN_OUT_REASON.SESSION_EXPIRED);
      });

      it('should handle immediate logout errors and redirect', async () => {
        (mockDependencies.core.logout as Mock).mockImplementation(() => {
          return Promise.reject(new BaseError('LOGOUT_ERROR', 'Logout failed'));
        });

        await lifeCycleRepository.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);

        expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalledWith(SIGN_OUT_REASON.SESSION_EXPIRED);
      });

      it('should handle unknown errors in immediate logout', async () => {
        (mockDependencies.core.logout as Mock).mockImplementation(() => {
          return Promise.reject(new Error('Unknown error'));
        });

        await lifeCycleRepository.logout(SIGN_OUT_REASON.SESSION_EXPIRED, false);

        expect((amplify as any).publish).toHaveBeenCalledWith(WebAppEvents.LIFECYCLE.SIGNED_OUT, false);
      });

      it('should logout via backend when online for non-immediate reasons', async () => {
        Object.defineProperty(window.navigator, 'onLine', {configurable: true, value: true});

        await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

        expect(mockDependencies.eventRepository.disconnectWebSocket).toHaveBeenCalled();
        expect((amplify as any).publish).toHaveBeenCalledWith(WebAppEvents.LIFECYCLE.SIGNED_OUT, false);
      });

      it('should handle backend logout errors and redirect', async () => {
        (mockDependencies.core.logout as Mock).mockRejectedValue(new Error('Backend error'));

        await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

        expect(lifeCycleRepository.redirectToLogin).toHaveBeenCalledWith(SIGN_OUT_REASON.USER_REQUESTED);
      });

      it('should wait for online connectivity when offline', async () => {
        Object.defineProperty(window.navigator, 'onLine', {configurable: true, value: false});
        const addEventListenerSpy = vi.spyOn(window, 'addEventListener').mockImplementation(() => {
          return undefined;
        });

        await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

        expect(addEventListenerSpy).toHaveBeenCalledWith('online', expect.any(Function));
        expect((amplify as any).publish).not.toHaveBeenCalled();
      });
    });

    it('should publish SIGNED_OUT event with correct clearData flag', async () => {
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, true);

      expect((amplify as any).publish).toHaveBeenCalledWith(WebAppEvents.LIFECYCLE.SIGNED_OUT, true);
    });

    it('should clear typing users state', async () => {
      const clearTypingUsersMock = vi.fn();
      (useTypingIndicatorState as any).getState = vi.fn().mockReturnValue({
        clearTypingUsers: clearTypingUsersMock,
      });

      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(clearTypingUsersMock).toHaveBeenCalled();
    });

    it('should disconnect WebSocket', async () => {
      await lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(mockDependencies.eventRepository.disconnectWebSocket).toHaveBeenCalled();
    });
  });

  describe('state management', () => {
    it('should track logging out state', async () => {
      expect(lifeCycleRepository.getIsLoggingOut()).toBe(false);

      const logoutPromise = lifeCycleRepository.logout(SIGN_OUT_REASON.USER_REQUESTED, false);

      expect(lifeCycleRepository.getIsLoggingOut()).toBe(true);
      await logoutPromise;
    });

    it('should reset logging out state', () => {
      lifeCycleRepository['isCurrentlyLoggingOut'] = true;

      lifeCycleRepository.resetLogoutState();

      expect(lifeCycleRepository.getIsLoggingOut()).toBe(false);
    });
  });

  describe('doSimpleRedirect function', () => {
    it('should redirect to auth with search params', () => {
      setWindowLocation('/?test=1');

      doSimpleRedirect(SIGN_OUT_REASON.USER_REQUESTED);

      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/?test=1');
    });

    it('should save redirect hash for user profiles when not signed in', () => {
      const mockSetItem = vi.spyOn(Storage.prototype, 'setItem');
      setWindowLocation('/#/user/123');

      doSimpleRedirect(SIGN_OUT_REASON.NOT_SIGNED_IN);

      expect(mockSetItem).toHaveBeenCalledWith('LOGIN_REDIRECT_KEY', '#/user/123');
      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/');
      mockSetItem.mockRestore();
    });

    it('should add reason parameter for immediate sign out reasons', () => {
      setWindowLocation('/');

      doSimpleRedirect(SIGN_OUT_REASON.SESSION_EXPIRED);

      expect(replaceLocationMock).toHaveBeenCalledWith('/auth/?reason=expired');
    });
  });
});
