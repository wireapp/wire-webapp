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

import {setStrings, translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import '../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../test/vitest/webappLegacyTestSetup';

import {act, fireEvent, render, waitFor, screen} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {ClientType} from '../../../apiClient/client/clientType';
import {BackendError} from '../../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {Runtime} from '../../../commons/util/runtime';
import type {RecursivePartial} from '../../../commons/util/typeUtil';
import {StatusCodes} from 'http-status-codes';
import {Provider} from 'react-redux';
import {HashRouter as Router, Route, Routes} from 'react-router';
import {IntlProvider} from 'react-intl';
import type {ComponentProps, ReactNode} from 'react';

import {Login} from './login';
import * as authHelpers from '../../util/helpers';

import {Config, Configuration} from '../../../config';
import {configureStore} from '../../configureStore';
import {actionRoot} from '../../module/action';
import {AuthActionCreator} from '../../module/action/creator/authActionCreator';
import {LabeledError} from '../../module/action/labeledError';
import {initialRootState, ThunkDispatch} from '../../module/reducer';
import {ROUTE} from '../../route';
import {mockStoreFactory} from '../../util/test/mockStoreFactory';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';
import en from '../../../../i18n/en-US.json';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

type RenderLoginOptions = {
  readonly component: ReactNode;
  readonly rootProviderWrapperForTest?: ReturnType<typeof createRootProviderWrapperForTest>;
  readonly store: ComponentProps<typeof Provider>['store'];
};

function renderLogin(options: RenderLoginOptions): ReturnType<typeof render> {
  const {component, rootProviderWrapperForTest = defaultTranslateRootProviderWrapper, store} = options;
  setStrings({en});

  return render(component, {
    wrapper: ({children}) => {
      return (
        <Router>
          <ThemeProvider>
            {rootProviderWrapperForTest({
              children: (
                <Provider store={store}>
                  <IntlProvider locale="en" messages={en}>
                    {children}
                  </IntlProvider>
                </Provider>
              ),
            })}
          </ThemeProvider>
        </Router>
      );
    },
  });
}

const configurationSource: {readonly getConfig: () => RecursivePartial<Configuration>} = Config;

Object.defineProperty(window, 'matchMedia', {
  value: vi.fn((query: string): MediaQueryList => {
    return {
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    } as MediaQueryList;
  }),
  writable: true,
});

Object.defineProperty(window, 'scrollTo', {
  value: vi.fn(),
  writable: true,
});

describe('Login', () => {
  afterEach(vi.restoreAllMocks);

  const originalUrl = window.location.href;
  afterEach(() => {
    window.history.replaceState({}, '', originalUrl);
  });

  it.each([false, true])('successfully logs in with email (OAuth: %s)', async isOAuth => {
    const query = '?client_id=client&scope=read%3Aself&state=a%2Bb&code_challenge=challenge&code_challenge_method=S256';
    if (isOAuth) {
      window.history.replaceState({}, '', `#${ROUTE.PASSWORD_LOGIN}${query}`);
      vi.spyOn(actionRoot.authAction, 'doInit').mockReturnValue(() => {
        return Promise.reject(new Error('No existing session'));
      });
    }
    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });

    const email = 'email@mail.com';
    const password = 'password';

    vi.spyOn(actionRoot.authAction, 'doLogin').mockReturnValue(() => {
      return Promise.resolve();
    });

    const {getByTestId} = renderLogin({
      component: <Login />,
      store: mockStoreFactory()(initialRootState),
    });

    const emailInput = getByTestId('enter-email');
    const passwordInput = getByTestId('enter-password');
    const submitButton = getByTestId('do-sign-in');

    fireEvent.change(emailInput, {target: {value: email}});
    fireEvent.change(passwordInput, {target: {value: password}});
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(actionRoot.authAction.doLogin).toHaveBeenCalledWith(
        {clientType: ClientType.PERMANENT, email, password},
        undefined,
      );
    });

    expect(historyPushSpy).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
      isOAuth ? `#${ROUTE.AUTHORIZE}/${query}` : `#${ROUTE.HISTORY_INFO}`,
    );
  });

  it('redirects to client deletion page if max devices is reached', async () => {
    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });

    const email = 'email@mail.com';
    const password = 'password';

    vi.spyOn(actionRoot.authAction, 'doLogin').mockReturnValue(() => {
      return Promise.reject(
        new BackendError('Too many clients', BackendErrorLabel.TOO_MANY_CLIENTS, StatusCodes.NOT_FOUND),
      );
    });

    const {getByTestId} = renderLogin({
      component: <Login />,
      store: mockStoreFactory()(initialRootState),
    });

    const emailInput = getByTestId('enter-email');
    const passwordInput = getByTestId('enter-password');
    const submitButton = getByTestId('do-sign-in');

    fireEvent.change(emailInput, {target: {value: email}});
    fireEvent.change(passwordInput, {target: {value: password}});
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(actionRoot.authAction.doLogin).toHaveBeenCalledWith(
        {clientType: ClientType.PERMANENT, email, password},
        undefined,
      );
    });

    expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.CLIENTS}`);
  });

  it('successfully logs in with handle', async () => {
    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });

    const handle = 'extra-long-handle-with-special-characters...';
    const password = 'password';

    vi.spyOn(actionRoot.authAction, 'doLogin').mockReturnValue(() => {
      return Promise.resolve();
    });

    const {getByTestId} = renderLogin({
      component: <Login />,
      store: mockStoreFactory()(initialRootState),
    });

    const emailInput = getByTestId('enter-email');
    const passwordInput = getByTestId('enter-password');
    const submitButton = getByTestId('do-sign-in');

    fireEvent.change(emailInput, {target: {value: handle}});
    fireEvent.change(passwordInput, {target: {value: password}});
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(actionRoot.authAction.doLogin).toHaveBeenCalledWith(
        {clientType: ClientType.PERMANENT, handle, password},
        undefined,
      );
    });

    expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.HISTORY_INFO}`);
  });

  it('keeps invalid credentials visible after a failed Electron login rerender', async () => {
    const invalidCredentialsError = new BackendError(
      'Authentication failed',
      BackendErrorLabel.INVALID_CREDENTIALS,
      StatusCodes.FORBIDDEN,
    );
    const authErrorTransitions: (Error | null)[] = [];

    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
    vi.spyOn(actionRoot.authAction, 'doLogin').mockReturnValue(async (dispatch: ThunkDispatch): Promise<void> => {
      dispatch(AuthActionCreator.startLogin());
      dispatch(AuthActionCreator.failedLogin(invalidCredentialsError));
      throw invalidCredentialsError;
    });

    const store = configureStore();
    store.subscribe(() => {
      authErrorTransitions.push(store.getState().authState.error);
    });

    const {getByTestId} = renderLogin({component: <Login />, store});

    fireEvent.change(getByTestId('enter-email'), {target: {value: 'email@mail.com'}});
    fireEvent.change(getByTestId('enter-password'), {target: {value: 'wrong-password'}});
    fireEvent.click(getByTestId('do-sign-in'));

    await waitFor(() => {
      expect(getByTestId('error-message')).toBeVisible();
    });

    const errorMessage = getByTestId('error-message');
    const finalAuthErrorTransition = authErrorTransitions[authErrorTransitions.length - 1];
    expect(errorMessage).toHaveAttribute('data-uie-value', BackendErrorLabel.INVALID_CREDENTIALS);
    expect(getByTestId('do-sign-in')).toBeVisible();
    expect(store.getState().authState.error).toBe(invalidCredentialsError);
    expect(finalAuthErrorTransition).toBe(invalidCredentialsError);
  });

  it('shows the local storage error and allows the user to retry login', async () => {
    const databaseOpenError = new LabeledError(
      LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN,
      new Error('Failed to open the CoreCrypto database'),
    );
    let loginAttempts = 0;
    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });

    vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
    const doLogin = vi
      .spyOn(actionRoot.authAction, 'doLogin')
      .mockReturnValue(async (dispatch: ThunkDispatch): Promise<void> => {
        dispatch(AuthActionCreator.startLogin());
        loginAttempts += 1;
        if (loginAttempts === 1) {
          dispatch(AuthActionCreator.failedLogin(databaseOpenError));
          throw databaseOpenError;
        }
        dispatch(AuthActionCreator.successfulLogin());
      });

    const {getByTestId} = renderLogin({component: <Login />, store: configureStore()});

    fireEvent.change(getByTestId('enter-email'), {target: {value: 'email@mail.com'}});
    fireEvent.change(getByTestId('enter-password'), {target: {value: 'password'}});
    fireEvent.click(getByTestId('do-sign-in'));

    const errorMessage = await waitFor(() => {
      const currentErrorMessage = getByTestId('error-message');
      expect(currentErrorMessage).toBeVisible();
      return currentErrorMessage;
    });
    expect(errorMessage).toHaveAttribute('data-uie-value', LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN);
    expect(errorMessage).toHaveTextContent(
      'Wire couldn’t open your local message storage. Please try logging in again.',
    );
    expect(getByTestId('do-sign-in')).toBeEnabled();

    fireEvent.click(getByTestId('do-sign-in'));

    await waitFor(() => {
      expect(doLogin).toHaveBeenCalledTimes(2);
      expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.HISTORY_INFO}`);
    });
  });

  it('has disabled submit button as long as one input is empty', () => {
    const {getByTestId} = renderLogin({
      component: <Login />,
      store: mockStoreFactory()(initialRootState),
    });

    const emailInput = getByTestId('enter-email');
    const passwordInput = getByTestId('enter-password');
    const submitButton = getByTestId('do-sign-in') as HTMLButtonElement;

    expect(submitButton.disabled).toBe(true);
    fireEvent.change(emailInput, {target: {value: 'e'}});

    expect(submitButton.disabled).toBe(true);
    fireEvent.change(passwordInput, {target: {value: 'e'}});

    expect(submitButton.disabled).toBe(false);
  });

  describe('with account registration and SSO disabled', () => {
    it('hides the back button', () => {
      vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
        FEATURE: {
          ENABLE_ACCOUNT_REGISTRATION: false,
          ENABLE_DOMAIN_DISCOVERY: false,
          ENABLE_SSO: false,
        },
      });
      const {queryByTestId} = renderLogin({
        component: <Login />,
        store: mockStoreFactory()(initialRootState),
      });

      const backButton = queryByTestId('go-index');
      expect(backButton).toBeNull();
    });
  });

  describe('with account registration enabled', () => {
    it('shows the back button', () => {
      vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
        FEATURE: {
          ENABLE_ACCOUNT_REGISTRATION: true,
        },
      });
      const {getByTestId} = renderLogin({
        component: <Login />,
        store: mockStoreFactory()(initialRootState),
      });

      const backButton = getByTestId('go-index');
      expect(backButton).not.toBeNull();
    });
  });
});

describe.each([
  '?scope=read%3Aself&client_id=client&state=a%2Bb&code_challenge=challenge&code_challenge_method=S256',
  '?client_id=client&scope=read%3Aself&state=a%2Bb&code_challenge=challenge&code_challenge_method=S256',
])('OAuth login entry (%s)', query => {
  const originalUrl = window.location.href;

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', originalUrl);
  });

  it('routes a direct OAuth login request to the enterprise entry with its query intact', async () => {
    window.history.replaceState({}, '', `#/login/${query}`);
    vi.spyOn(authHelpers, 'getEnterpriseLoginV2FF').mockReturnValue(true);
    const replace = vi.spyOn(history, 'replaceState').mockReturnValue(undefined);
    vi.spyOn(actionRoot.authAction, 'doInit').mockReturnValue(() => {
      return Promise.reject(new Error('No existing session'));
    });
    renderLogin({
      component: <Login />,
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          translate: translateForTest,
        }),
      ),
      store: mockStoreFactory()(initialRootState),
    });

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#/sso/${query}`);
    });
  });

  it('preserves OAuth when an existing session reaches the device limit', async () => {
    window.history.replaceState({}, '', `#/login/${query}`);
    vi.spyOn(authHelpers, 'getEnterpriseLoginV2FF').mockReturnValue(true);
    vi.spyOn(actionRoot.authAction, 'doInit').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.clientAction, 'doInitializeClient').mockReturnValue(() => {
      return Promise.reject(
        new BackendError('Too many clients', BackendErrorLabel.TOO_MANY_CLIENTS, StatusCodes.FORBIDDEN),
      );
    });
    const push = vi.spyOn(history, 'pushState').mockReturnValue(undefined);
    renderLogin({
      component: <Login />,
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          translate: translateForTest,
        }),
      ),
      store: mockStoreFactory()(initialRootState),
    });

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.CLIENTS}${query}`);
    });
  });

  it('keeps the password step accessible after enterprise email discovery', async () => {
    window.history.replaceState({}, '', `#${ROUTE.PASSWORD_LOGIN}${query}`);
    vi.spyOn(authHelpers, 'getEnterpriseLoginV2FF').mockReturnValue(true);
    const init = vi.spyOn(actionRoot.authAction, 'doInit').mockReturnValue(() => {
      return Promise.resolve();
    });
    const initializeClient = vi.spyOn(actionRoot.clientAction, 'doInitializeClient').mockReturnValue(() => {
      return Promise.reject(new Error('No existing session'));
    });

    await act(async () => {
      renderLogin({
        component: (
          <Routes>
            <Route path={`${ROUTE.LOGIN}/*`} element={<Login />} />
            <Route path={`${ROUTE.SSO}/*`} element={<div>Unexpected SSO redirect</div>} />
          </Routes>
        ),
        rootProviderWrapperForTest: createRootProviderWrapperForTest(
          createRootContextValueForTest({
            fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
            translate: translateForTest,
          }),
        ),
        store: mockStoreFactory()(initialRootState),
      });
    });

    expect(init).toHaveBeenCalled();
    expect(initializeClient).toHaveBeenCalled();
    expect(window.location.hash).toBe(`#${ROUTE.PASSWORD_LOGIN}${query}`);
    expect(screen.getByTestId('enter-password')).toBeInTheDocument();
    expect(screen.queryByText('Unexpected SSO redirect')).not.toBeInTheDocument();
  });
});
