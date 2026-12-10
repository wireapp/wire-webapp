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

import {isNonEmptyString, isNullOrUndefined, isTruthy} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {Maybe} from 'true-myth';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {SIGN_OUT_REASON} from '../../auth/signOutReason';
import {URLParameter} from '../../auth/urlParameter';
import {useTypingIndicatorState} from '../../components/inputBar/typingIndicator/useTypingIndicatorState/useTypingIndicatorState';
import {BaseError} from '../../error/baseError';
import {ClientError} from '../../error/clientError';
import {externalUrl} from '../../externalRoute';
import type {Logger} from '../../logger/logger';
import {replaceBrowserLocation} from '../../navigation/browserLocation';
import type {Outbox} from '../../outbox/types';
import type {Core} from '../../service/coreSingleton';
import {getLogger} from '../../util/logger';
import {includesString} from '../../util/stringUtil';
import {appendParameter} from '../../util/urlUtil';
import {WebAppEvents} from '../../webAppEvents';
import {CacheRepository} from '../cache/cacheRepository';
import type {ClientRepository} from '../client/clientRepository';
import type {ConversationRepository} from '../conversation/conversationRepository';
import type {EventRepository} from '../event/eventRepository';
import {StorageKey} from '../storage/storageKey';
import type {StorageRepository} from '../storage/storageRepository';
import type {UserRepository} from '../user/userRepository';

const LogoutConfig = {
  LOGIN_REDIRECT_STORAGE_KEY: 'LOGIN_REDIRECT_KEY',
  IMMEDIATE_LOGOUT_REASONS: [
    SIGN_OUT_REASON.NO_APP_CONFIG,
    SIGN_OUT_REASON.ACCOUNT_DELETED,
    SIGN_OUT_REASON.CLIENT_REMOVED,
    SIGN_OUT_REASON.SESSION_EXPIRED,
  ],
  TEMPORARY_GUEST_REASONS: [
    SIGN_OUT_REASON.MULTIPLE_TABS,
    SIGN_OUT_REASON.SESSION_EXPIRED,
    SIGN_OUT_REASON.USER_REQUESTED,
  ],
};

/**
 * Simple redirect function for authentication flow.
 * Handles user profile URL saving and immediate sign-out reason parameter addition.
 */
export const doSimpleRedirect = (signOutReason: SIGN_OUT_REASON): void => {
  let url = `/auth/${location.search}`;

  if (location.hash.startsWith('#/user/') && signOutReason === SIGN_OUT_REASON.NOT_SIGNED_IN) {
    localStorage.setItem('LOGIN_REDIRECT_KEY', location.hash);
  }

  const immediateSignOutReasons = LogoutConfig.IMMEDIATE_LOGOUT_REASONS;

  if (immediateSignOutReasons.includes(signOutReason)) {
    url = appendParameter(url, `${URLParameter.REASON}=${signOutReason}`);
  }

  replaceBrowserLocation(url);
};

export interface LifeCycleDependencies {
  readonly cleanupAccountLogs: (qualifiedId: Maybe<Readonly<QualifiedId>>) => Promise<void>;
  clientRepository: ClientRepository;
  conversationRepository: ConversationRepository;
  eventRepository: EventRepository;
  storageRepository: StorageRepository;
  userRepository: UserRepository;
  core: Core;
  /** Present only when the outbox is enabled; its attempts must end before the session does */
  outbox?: Outbox;
}

/**
 * Repository responsible for managing user lifecycle events like logout and redirect flows.
 * Handles data cleanup, authentication redirects, and maintains logout state.
 */
export class LifeCycleRepository {
  private readonly logger: Logger;
  private isCurrentlyLoggingOut = false;

  // Configuration constants for sign-out behavior
  private static readonly LOGOUT_CONFIG = LogoutConfig;

  constructor(private readonly dependencies: LifeCycleDependencies) {
    this.logger = getLogger('LifeCycleRepository');
  }

  /**
   * Handles login redirect after connectivity verification.
   * Temporary guests are redirected to the main website instead of login.
   */
  public redirectToLogin = (signOutReason: SIGN_OUT_REASON): void => {
    this.logger.info(
      `Initiating redirect to login. Sign-out reason: '${signOutReason}'. Checking for temporary guest and main website redirection.`,
    );

    const isTemporaryGuestSignOut = LifeCycleRepository.LOGOUT_CONFIG.TEMPORARY_GUEST_REASONS.includes(signOutReason);
    const currentUser = this.dependencies.userRepository['userState'].self();
    const isTemporaryGuestUser = currentUser?.isTemporaryGuest();

    // Redirect temporary guests to main website instead of login page
    if (isTemporaryGuestSignOut && isTemporaryGuestUser && isNonEmptyString(externalUrl.website)) {
      this.logger.info('User is a temporary guest. Redirecting to main website instead of login page.');
      return replaceBrowserLocation(externalUrl.website);
    }

    this.logger.debug('Proceeding with simple redirect to login page.');
    doSimpleRedirect(signOutReason);
  };

  /**
   * Performs complete user logout with selective data cleanup based on sign-out reason.
   * Handles different cleanup scenarios: normal logout, data wipe, client removal, crypto issues.
   */
  public logout = async (signOutReason: SIGN_OUT_REASON, shouldClearAllData: boolean): Promise<void> => {
    // Prevent concurrent logout operations
    if (this.isCurrentlyLoggingOut) {
      this.logger.warn('Logout requested while another logout is already in progress. Ignoring duplicate request.');
      return;
    }
    this.logger.info(`Logout process started. Reason: '${signOutReason}', Clear all data: ${shouldClearAllData}`);
    this.isCurrentlyLoggingOut = true;

    // Match Desktop's SIGNED_OUT clearData contract independently of the sign-out reason.
    if (shouldClearAllData) {
      const accountIdentity = Maybe.of(this.dependencies.userRepository['userState'].self()?.qualifiedId).map(
        qualifiedId => {
          return {...qualifiedId};
        },
      );
      try {
        // Start before session destruction and the offline branch; composition closes persistence immediately.
        await this.dependencies.cleanupAccountLogs(accountIdentity);
      } catch {
        this.logger.warn('Account browser log deletion failed');
      }
    }

    // Helper function to notify about logout completion and redirect
    const completeLogoutAndRedirect = (): void => {
      this.logger.info(
        `Logout process completed. Redirecting to login. Reason: ${signOutReason}, ClearAllData: ${shouldClearAllData}`,
      );
      amplify.publish(WebAppEvents.LIFECYCLE.SIGNED_OUT, shouldClearAllData);
      this.redirectToLogin(signOutReason);
    };

    // Main logout operation with comprehensive cleanup
    const performLogout = async (): Promise<void> => {
      await this.cleanupActiveSession();
      await this.cleanupLocalStorage(signOutReason, shouldClearAllData);
      await this.performCoreLogout(signOutReason, shouldClearAllData);
      await this.cleanupPersistentStorage(shouldClearAllData);

      return completeLogoutAndRedirect();
    };

    // Backend logout with error handling
    const performBackendLogout = async (): Promise<void> => {
      this.logger.info(`Logout triggered by '${signOutReason}': Disconnecting user from the backend.`);
      try {
        await performLogout();
      } catch (error: unknown) {
        this.logger.error(
          `Logout triggered by '${signOutReason}' and errored: ${error instanceof Error ? error.message : error}.`,
        );
        // Fallback to redirect even if logout fails
        completeLogoutAndRedirect();
      }
    };

    // Handle immediate logout scenarios
    const requiresImmediateLogout = LifeCycleRepository.LOGOUT_CONFIG.IMMEDIATE_LOGOUT_REASONS.includes(signOutReason);

    if (requiresImmediateLogout) {
      try {
        return await performLogout();
      } catch (error: unknown) {
        if (error instanceof BaseError) {
          this.logger.error(`Logout triggered by '${signOutReason}' and errored: ${error.message}.`);
        }
        return completeLogoutAndRedirect();
      }
    }

    // If online, perform backend logout immediately
    if (navigator.onLine) {
      return performBackendLogout();
    }

    // Wait for connectivity before attempting backend logout
    this.logger.warn('No internet access. Continuing when internet connectivity regained.');
    window.addEventListener('online', () => {
      return performBackendLogout();
    });
  };

  /**
   * Cleans up active conversation state and disconnects WebSocket connections.
   */
  private readonly cleanupActiveSession = async (): Promise<void> => {
    this.logger.debug(
      'Cleaning up active session: ending typing indicators, disconnecting events, and clearing conversation state.',
    );
    const activeConversation = this.dependencies.conversationRepository.getActiveConversation();

    // Send typing stop notification for active conversation
    if (!isNullOrUndefined(activeConversation)) {
      try {
        await this.dependencies.conversationRepository.sendTypingStop(activeConversation);
        this.logger.debug('Sent typing stop notification for active conversation during logout.');
      } catch (error: unknown) {
        this.logger.warn('Failed to send typing stop before logout.', {error});
      }
    }

    // Clear all typing indicators
    const {clearTypingUsers} = useTypingIndicatorState.getState();
    clearTypingUsers();
    this.logger.debug('Cleared all typing indicators.');

    // Disconnect from real-time events
    this.dependencies.eventRepository.disconnectWebSocket();
    this.logger.debug('Disconnected from real-time event WebSocket.');

    await this.dependencies.outbox?.stop();
  };

  /**
   * Selectively clears localStorage while preserving necessary authentication keys.
   * Handles cookie label preservation based on data clearing preferences.
   */
  private readonly cleanupLocalStorage = async (
    signOutReason: SIGN_OUT_REASON,
    shouldClearAllData: boolean,
  ): Promise<void> => {
    this.logger.debug('Starting selective localStorage cleanup. Evaluating which keys to preserve and what to wipe.');
    // Always preserve the login preference
    const storageKeysToPreserve = [StorageKey.AUTH.SHOW_LOGIN];

    // Determine if we should keep permanent client data
    const shouldPreservePermanentClientData = this.shouldKeepPermanentClientData(shouldClearAllData);
    if (shouldPreservePermanentClientData) {
      storageKeysToPreserve.push(StorageKey.AUTH.PERSIST);
      this.logger.debug('Permanent client data will be preserved in localStorage.');
    }

    // Handle cookie label preservation
    const currentUser = this.dependencies.userRepository['userState'].self();
    if (isTruthy(currentUser)) {
      const cookieLabelsToPreserve = this.determineCookieLabelsToPreserve(
        Maybe.of(currentUser.email()),
        shouldClearAllData,
      );
      storageKeysToPreserve.push(...cookieLabelsToPreserve);

      // Clear localStorage selectively, keeping conversation input for session expiry
      const shouldPreserveConversationInput = signOutReason === SIGN_OUT_REASON.SESSION_EXPIRED;
      const deletedKeys = CacheRepository.clearLocalStorage(shouldPreserveConversationInput, storageKeysToPreserve);
      this.logger.debug(`Selective localStorage cleanup complete. Deleted ${deletedKeys.length} keys.`, {deletedKeys});
    }

    // Perform complete localStorage wipe for specific scenarios
    const requiresCompleteLocalStorageWipe = this.shouldWipeLocalStorage(signOutReason, shouldClearAllData);
    if (requiresCompleteLocalStorageWipe) {
      this.logger.warn('Performing full localStorage wipe due to sign-out reason or user request.');
      localStorage.clear();
    }
  };

  /**
   * Determines whether to preserve permanent client data based on client type and user preferences.
   */
  private readonly shouldKeepPermanentClientData = (shouldClearAllData: boolean): boolean => {
    this.logger.debug('Checking if permanent client data should be preserved during logout.');
    if (shouldClearAllData) {
      return false;
    }

    try {
      return this.dependencies.clientRepository.isCurrentClientPermanent();
    } catch (error: unknown) {
      // Handle case where client is not set
      const isClientNotSetError = error instanceof ClientError && error.type === ClientError.TYPE.CLIENT_NOT_SET;
      if (isClientNotSetError) {
        return false;
      }
      throw error;
    }
  };

  /**
   * Determines which cookie labels should be preserved during logout.
   * User's own cookie label is deleted only when explicitly clearing all data.
   */
  private readonly determineCookieLabelsToPreserve = (email: Maybe<string>, shouldClearAllData: boolean): string[] => {
    this.logger.debug('Determining which cookie labels to preserve during logout.');
    const userCookieLabelKey = this.dependencies.clientRepository.constructCookieLabelKey(email);
    const allStorageKeys = Object.keys(amplify.store());

    return allStorageKeys.filter(storageKey => {
      const isCookieLabel = includesString(storageKey, StorageKey.AUTH.COOKIE_LABEL);
      const isCurrentUserCookieLabel = storageKey === userCookieLabelKey;
      const shouldDeleteCurrentUserLabel = isCurrentUserCookieLabel && shouldClearAllData;

      // Preserve cookie labels except user's own when clearing all data
      return isCookieLabel && !shouldDeleteCurrentUserLabel;
    });
  };

  /**
   * Determines if localStorage should be completely wiped based on sign-out reason and user preferences.
   */
  private readonly shouldWipeLocalStorage = (signOutReason: SIGN_OUT_REASON, shouldClearAllData: boolean): boolean => {
    this.logger.debug('Evaluating if a complete localStorage wipe is required.');
    const isClientRemoved = signOutReason === SIGN_OUT_REASON.CLIENT_REMOVED;
    const isCryptoIssue = signOutReason === SIGN_OUT_REASON.MLS_CLIENT_MISMATCH;

    return shouldClearAllData || isClientRemoved || isCryptoIssue;
  };

  /**
   * Performs core logout operation with appropriate data clearing flags.
   * Handles different scenarios: normal logout, identity wipe, crypto wipe.
   */
  private readonly performCoreLogout = async (
    signOutReason: SIGN_OUT_REASON,
    shouldClearAllData: boolean,
  ): Promise<void> => {
    this.logger.info('Performing core logout operation. Determining data wipe requirements.');
    // Determine what type of data clearing is needed - these flags are mutually exclusive
    const shouldWipeCryptoData = signOutReason === SIGN_OUT_REASON.MLS_CLIENT_MISMATCH;
    let shouldWipeIdentityData = shouldClearAllData || signOutReason === SIGN_OUT_REASON.CLIENT_REMOVED;

    // Log crypto mismatch for debugging
    if (shouldWipeCryptoData) {
      this.logger.error('Client mismatch detected. Crypto data and local client will be wiped.');
      shouldWipeIdentityData = false; // Crypto wipe takes precedence
    }

    // Perform core logout with appropriate flags
    await this.dependencies.core.logout({
      clearAllData: shouldWipeIdentityData,
      clearCryptoData: shouldWipeCryptoData,
    });
    this.logger.info('Core logout operation completed.');
  };

  /**
   * Cleans up persistent database storage when user requests complete data removal.
   */
  private readonly cleanupPersistentStorage = async (shouldClearAllData: boolean): Promise<void> => {
    if (!shouldClearAllData) {
      this.logger.debug('Persistent storage cleanup skipped: full data removal not requested.');
      return;
    }
    this.logger.info('Initiating persistent storage cleanup: deleting database.');

    // Delete database with error handling
    try {
      await this.dependencies.storageRepository.deleteDatabase();
      this.logger.info('Database deleted successfully as part of persistent storage cleanup.');
    } catch (error: unknown) {
      this.logger.error('Failed to delete database before logout', {error});
    }
  };

  /**
   * Returns the current logout state.
   */
  getIsLoggingOut = (): boolean => {
    return this.isCurrentlyLoggingOut;
  };

  /**
   * Resets the logout state.
   */
  resetLogoutState = (): void => {
    this.logger.debug('Resetting logout state. Ready for new logout operations.');
    this.isCurrentlyLoggingOut = false;
  };
}
