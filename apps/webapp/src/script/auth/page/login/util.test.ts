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

import '../../../util/test/mock/wireEnvMock';

import {DomainRedirect} from '../../../apiClient/account/domainRedirect';
import {ClientType} from '../../../apiClient/client/clientType';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel, SyntheticErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {StatusCodes} from 'http-status-codes';
import type {Dispatch, UnknownAction} from 'redux';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {actionRoot as ROOT_ACTIONS} from '../../module/action';
import {ROUTE} from '../../route';

import {buildDomainRedirectUrl, handleEnterpriseLogin, handleSSOBackendError, requiresPasswordModal} from './util';

import type {APIClient} from '../../../service/apiClientSingleton';

describe('Login util', () => {
  let originalUrl = window.location.href;
  let originalHistoryState: unknown = window.history.state;

  beforeEach(() => {
    originalUrl = window.location.href;
    originalHistoryState = window.history.state;
  });

  afterEach(() => {
    try {
      window.history.replaceState(originalHistoryState, '', originalUrl);
    } finally {
      vi.restoreAllMocks();
    }
  });

  describe('requiresPasswordModal', () => {
    it('returns true if modal is closed and conversation has password', () => {
      expect(requiresPasswordModal(false, true, null)).toBe(true);
    });

    it('returns true for invalid conversation password error when modal is closed', () => {
      const error = new BackendError(
        'Invalid conversation password',
        BackendErrorLabel.INVALID_CONVERSATION_PASSWORD,
        StatusCodes.FORBIDDEN,
      );

      expect(requiresPasswordModal(false, false, error)).toBe(true);
    });

    it('returns false when modal is already open', () => {
      const error = new BackendError(
        'Invalid conversation password',
        BackendErrorLabel.INVALID_CONVERSATION_PASSWORD,
        StatusCodes.FORBIDDEN,
      );

      expect(requiresPasswordModal(true, true, error)).toBe(false);
    });
  });

  describe('buildDomainRedirectUrl', () => {
    it('adds client type and sso auto login params while preserving existing query', () => {
      const redirectUrl = buildDomainRedirectUrl(
        'https://example.wire.link/welcome?unused=value',
        'team=42',
        ClientType.PERMANENT,
      );

      expect(redirectUrl).toContain('https://example.wire.link/welcome?');
      expect(redirectUrl).toContain('team=42');
      expect(redirectUrl).toContain('clienttype=permanent');
      expect(redirectUrl).toContain('sso_auto_login=true');
    });
  });

  describe('handleSSOBackendError', () => {
    it.each([false, true])('preserves the request at the device limit (OAuth: %s)', isOAuth => {
      const query = '?client_id=test-client&scope=read%3Aself&state=encoded%2Bstate&code_challenge=challenge';
      window.history.replaceState({}, '', `#/sso${isOAuth ? query : ''}`);
      const navigate = vi.fn<(route: string) => void>();
      const resetAuthError = vi.fn<() => void>();
      const setSsoError = vi.fn<(error: BackendError) => void>();

      const error = new BackendError('Too many clients', BackendErrorLabel.TOO_MANY_CLIENTS, StatusCodes.NOT_FOUND);

      handleSSOBackendError(error, {navigate, resetAuthError, setSsoError});

      expect(resetAuthError).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(`${ROUTE.CLIENTS}${isOAuth ? query : ''}`);
      expect(setSsoError).not.toHaveBeenCalled();
    });

    it('sets SSO error for custom backend not found', () => {
      const navigate = vi.fn<(route: string) => void>();
      const resetAuthError = vi.fn<() => void>();
      const setSsoError = vi.fn<(error: BackendError) => void>();

      const error = new BackendError(
        'Custom backend not found',
        BackendErrorLabel.CUSTOM_BACKEND_NOT_FOUND,
        StatusCodes.NOT_FOUND,
      );

      handleSSOBackendError(error, {navigate, resetAuthError, setSsoError});

      expect(setSsoError).toHaveBeenCalledWith(error);
      expect(resetAuthError).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('does not set error or navigate for ignored errors', () => {
      const navigate = vi.fn<(route: string) => void>();
      const resetAuthError = vi.fn<() => void>();
      const setSsoError = vi.fn<(error: BackendError) => void>();

      const error = new BackendError('User cancelled', SyntheticErrorLabel.SSO_USER_CANCELLED_ERROR, StatusCodes.OK);

      handleSSOBackendError(error, {navigate, resetAuthError, setSsoError});

      expect(setSsoError).not.toHaveBeenCalled();
      expect(resetAuthError).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('sets SSO error and logs unknown errors', () => {
      const navigate = vi.fn<(route: string) => void>();
      const resetAuthError = vi.fn<() => void>();
      const setSsoError = vi.fn<(error: BackendError) => void>();
      vi.spyOn(console, 'warn').mockReturnValue(undefined);

      const error = new BackendError('Unknown backend issue', BackendErrorLabel.SSO_FORBIDDEN, StatusCodes.FORBIDDEN);

      handleSSOBackendError(error, {navigate, resetAuthError, setSsoError});

      expect(setSsoError).toHaveBeenCalledWith(error);
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(resetAuthError).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('handleEnterpriseLogin', () => {
    const email = 'someone@example.com';
    const password = 'secret-password';

    let dispatch: Dispatch;
    let dispatchSpy: Mock<(action: UnknownAction) => void>;
    let navigate: Mock<(route: string) => void>;
    let loginWithSSO: Mock<(code: string, password?: string) => Promise<void>>;
    let getSSOCodeByEmail: Mock<APIClient['api']['account']['getSSOCodeByEmail']>;
    let getDomainRegistration: Mock<APIClient['api']['account']['getDomainRegistration']>;
    let apiClient: APIClient;

    beforeEach(() => {
      dispatchSpy = vi.fn<(action: UnknownAction) => void>();
      function recordDispatchedAction<ActionType extends UnknownAction>(action: ActionType): ActionType {
        dispatchSpy(action);

        return action;
      }

      dispatch = recordDispatchedAction;
      navigate = vi.fn<(route: string) => void>();
      loginWithSSO = vi.fn<(code: string, password?: string) => Promise<void>>().mockResolvedValue(undefined);
      getSSOCodeByEmail = vi.fn<APIClient['api']['account']['getSSOCodeByEmail']>();
      getDomainRegistration = vi.fn<APIClient['api']['account']['getDomainRegistration']>();
      apiClient = {
        api: {
          account: {
            getSSOCodeByEmail,
            getDomainRegistration,
          },
        },
      } as unknown as APIClient;
      vi.spyOn(ROOT_ACTIONS.authAction, 'pushAccountRegistrationData').mockImplementation(() => {
        return () => {
          return Promise.resolve();
        };
      });
    });

    it('dispatches registration data and navigates to login for no registration redirects', async () => {
      getSSOCodeByEmail.mockResolvedValue({sso_code: null});
      getDomainRegistration.mockResolvedValue({
        domain_redirect: DomainRedirect.NO_REGISTRATION,
        due_to_existing_account: true,
      });

      await handleEnterpriseLogin({email, password, loginWithSSO, dispatch, navigate, apiClient});

      expect(getSSOCodeByEmail).toHaveBeenCalledTimes(1);
      expect(getSSOCodeByEmail).toHaveBeenCalledWith(email);
      expect(getDomainRegistration).toHaveBeenCalledTimes(1);
      expect(getDomainRegistration).toHaveBeenCalledWith(email);
      expect(ROOT_ACTIONS.authAction.pushAccountRegistrationData).toHaveBeenCalledWith({
        accountCreationEnabled: false,
        shouldDisplayWarning: true,
      });
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(ROUTE.LOGIN);
      expect(loginWithSSO).not.toHaveBeenCalled();
    });

    it('preserves OAuth when email discovery selects password login', async () => {
      const query =
        '?client_id=client&redirect_uri=https%3A%2F%2Fexample.com%2Fcallback&scope=read%3Aself&state=a%2Bb%26c&response_type=code&code_challenge=challenge&code_challenge_method=S256';
      window.history.replaceState({}, '', `#/sso${query}`);
      getSSOCodeByEmail.mockResolvedValue({sso_code: null});
      getDomainRegistration.mockResolvedValue({domain_redirect: DomainRedirect.NONE});

      await handleEnterpriseLogin({email, password, loginWithSSO, dispatch, navigate, apiClient});

      expect(getSSOCodeByEmail).toHaveBeenCalledTimes(1);
      expect(getSSOCodeByEmail).toHaveBeenCalledWith(email);
      expect(getDomainRegistration).toHaveBeenCalledTimes(1);
      expect(getDomainRegistration).toHaveBeenCalledWith(email);
      expect(navigate).toHaveBeenCalledWith(`${ROUTE.PASSWORD_LOGIN}${query}`);
      expect(loginWithSSO).not.toHaveBeenCalled();
    });

    it('calls SSO login for SSO redirects', async () => {
      getSSOCodeByEmail.mockResolvedValue({sso_code: null});
      getDomainRegistration.mockResolvedValue({domain_redirect: DomainRedirect.SSO, sso_code: 'wire-sso-code'});

      await handleEnterpriseLogin({email, password, loginWithSSO, dispatch, navigate, apiClient});

      expect(getSSOCodeByEmail).toHaveBeenCalledTimes(1);
      expect(getSSOCodeByEmail).toHaveBeenCalledWith(email);
      expect(getDomainRegistration).toHaveBeenCalledTimes(1);
      expect(getDomainRegistration).toHaveBeenCalledWith(email);
      expect(loginWithSSO).toHaveBeenCalledWith('wire-sso-code', password);
      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('dispatches backend URL and navigates to custom backend route for backend redirects', async () => {
      getSSOCodeByEmail.mockResolvedValue({sso_code: null});
      getDomainRegistration.mockResolvedValue({
        domain_redirect: DomainRedirect.BACKEND,
        backend: {
          config_url: 'https://backend.example/config.json',
          webapp_url: 'https://backend.example/auth',
        },
      });

      await handleEnterpriseLogin({email, password, loginWithSSO, dispatch, navigate, apiClient});

      expect(getSSOCodeByEmail).toHaveBeenCalledTimes(1);
      expect(getSSOCodeByEmail).toHaveBeenCalledWith(email);
      expect(getDomainRegistration).toHaveBeenCalledTimes(1);
      expect(getDomainRegistration).toHaveBeenCalledWith(email);
      expect(ROOT_ACTIONS.authAction.pushAccountRegistrationData).toHaveBeenCalledWith({
        customBackendURL: 'https://backend.example/auth',
      });
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(ROUTE.CUSTOM_BACKEND);
      expect(loginWithSSO).not.toHaveBeenCalled();
    });
  });
});
