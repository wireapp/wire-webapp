/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import '../../../../../test/vitest/reactCleanupTestSetup';
import '../../../../../test/vitest/webappLegacyTestSetup';

import {act, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {ClientType} from '../../../apiClient/client/clientType';
import {IntlProvider} from 'react-intl';
import type {ComponentProps, ReactNode} from 'react';

import type {RecursivePartial} from '../../../commons/util/typeUtil';
import {noop} from 'noop-esm';
import {Provider} from 'react-redux';
import {HashRouter as Router} from 'react-router';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
  requireValueForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import {SingleSignOnForm} from './singleSignOnForm';

import {Config, Configuration} from '../../../config';
import germanMessages from '../../../../i18n/de-DE.json';
import {configureStore} from '../../configureStore';
import {actionRoot} from '../../module/action';
import {AuthActionCreator} from '../../module/action/creator/authActionCreator';
import {LabeledError} from '../../module/action/labeledError';
import {ValidationError} from '../../module/action/validationError';
import {initialRootState, ThunkDispatch} from '../../module/reducer';
import {ROUTE, QUERY_KEY} from '../../route';
import {mockStoreFactory} from '../../util/test/mockStoreFactory';
import {ThemeProvider} from '../../../uiKit/identity/theme/theme';
import {setStrings, translate} from '../../../util/localizerUtil/translate';
import en from '../../../../i18n/en-US.json';

type RenderSingleSignOnFormOptions = {
  readonly component: ReactNode;
  readonly rootProviderWrapperForTest?: ReturnType<typeof createRootProviderWrapperForTest>;
  readonly store: ComponentProps<typeof Provider>['store'];
};

const defaultRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

function renderSingleSignOnForm(options: RenderSingleSignOnFormOptions): ReturnType<typeof render> {
  const {component, rootProviderWrapperForTest = defaultRootProviderWrapper, store} = options;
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

const codeOrEmailInputId = 'enter-code';
const submitButtonId = 'do-sso-sign-in';
const temporaryCheckboxId = 'enter-public-computer-sso-sign-in';
const errorId = 'error-message';
const storageErrorMessageId = 'LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN';
const germanMessagesWithoutStorageError: Record<string, string> = {...germanMessages};
delete germanMessagesWithoutStorageError[storageErrorMessageId];

const configurationSource: {readonly getConfig: () => RecursivePartial<Configuration>} = Config;

describe('SingleSignOnForm', () => {
  afterEach(vi.restoreAllMocks);

  const originalUrl = window.location.href;

  afterEach(() => {
    window.history.replaceState({}, '', originalUrl);
  });

  it('prefills code and disables input with initial SSO code', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: false,
      },
    });

    const doLogin = vi.fn().mockReturnValue(() => {
      return Promise.resolve();
    });
    const initialCode = 'wire-cb6e4dfc-a4b0-4c59-a31d-303a7f5eb5ab';

    vi.spyOn(actionRoot.authAction, 'validateSSOCode').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.authAction, 'doFinalizeSSOLogin').mockReturnValue(() => {
      return Promise.resolve();
    });

    const {getByTestId} = renderSingleSignOnForm({
      component: <SingleSignOnForm {...{doLogin, initialCode}} />,
      store: mockStoreFactory()(initialRootState),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;

    expect(codeOrEmailInput.value).toEqual(initialCode);

    expect(codeOrEmailInput.disabled).toBe(true);

    expect(submitButton.disabled).toEqual(false);
  });

  it('successfully logs into account with SSO code', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: false,
      },
    });

    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });
    const doLogin = vi.fn().mockReturnValue(() => {
      return Promise.resolve();
    });
    const code = 'wire-cb6e4dfc-a4b0-4c59-a31d-303a7f5eb5ab';

    vi.spyOn(actionRoot.authAction, 'validateSSOCode').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.authAction, 'doFinalizeSSOLogin').mockReturnValue(() => {
      return Promise.resolve();
    });

    const {getByTestId} = renderSingleSignOnForm({
      component: <SingleSignOnForm {...{doLogin}} />,
      store: mockStoreFactory()(initialRootState),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;

    fireEvent.change(codeOrEmailInput, {target: {value: code}});
    fireEvent.click(submitButton);

    expect(actionRoot.authAction.validateSSOCode).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(doLogin).toHaveBeenCalledTimes(1);
    });

    expect(actionRoot.authAction.doFinalizeSSOLogin).toHaveBeenCalledTimes(1);

    expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.HISTORY_INFO}`);
  });

  it('consumes automatic SSO login after a storage failure and allows a manual retry', async () => {
    const ssoCode = 'wire-cb6e4dfc-a4b0-4c59-a31d-303a7f5eb5ab';
    const storageError = new LabeledError(
      LabeledError.GENERAL_ERRORS.CORE_CRYPTO_DATABASE_OPEN,
      new Error('Failed to open the CoreCrypto database'),
    );
    const warning = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const originalHistoryState = {entry: 'sso-login'};
    window.history.replaceState(
      originalHistoryState,
      '',
      `/auth/login?tracking=a%20b&${QUERY_KEY.SSO_AUTO_LOGIN}=true&theme=dark#/sso`,
    );
    const historyReplaceSpy = vi.spyOn(window.history, 'replaceState');

    vi.spyOn(actionRoot.authAction, 'validateSSOCode').mockReturnValue(() => {
      return Promise.resolve();
    });
    let finalizationAttempts = 0;
    const finalizeSSOLogin = vi
      .spyOn(actionRoot.authAction, 'doFinalizeSSOLogin')
      .mockReturnValue(async (dispatch: ThunkDispatch): Promise<void> => {
        finalizationAttempts += 1;
        if (finalizationAttempts === 1) {
          dispatch(AuthActionCreator.startLogin());
          dispatch(AuthActionCreator.failedLogin(storageError));
        }
        throw storageError;
      });

    const store = configureStore();
    const doLogin = vi.fn().mockResolvedValue(undefined);
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        translate: translateForTest,
      }),
    );
    function renderForm(): ReturnType<typeof render> {
      return render(
        <Router>
          {
            <ThemeProvider>
              {rootProviderWrapper({
                children: (
                  <Provider store={store}>
                    <IntlProvider locale="de-DE" messages={germanMessagesWithoutStorageError} onError={vi.fn()}>
                      <SingleSignOnForm doLogin={doLogin} initialCode={ssoCode} />
                    </IntlProvider>
                  </Provider>
                ),
              })}
            </ThemeProvider>
          }
        </Router>,
      );
    }
    let form = renderForm();

    await waitFor(() => {
      expect(form.getByTestId(errorId)).toHaveTextContent(
        'Wire couldn’t open your local message storage. Please try logging in again.',
      );
    });
    expect(doLogin).toHaveBeenCalledTimes(1);
    expect(finalizeSSOLogin).toHaveBeenCalledTimes(1);
    expect(new URLSearchParams(window.location.search).has(QUERY_KEY.SSO_AUTO_LOGIN)).toBe(false);
    expect(window.location.pathname).toBe('/auth/login');
    expect(window.location.search).toBe('?tracking=a%20b&theme=dark');
    expect(window.location.hash).toBe('#/sso');
    expect(window.history.state).toMatchObject(originalHistoryState);
    expect(historyReplaceSpy).toHaveBeenCalledWith(
      expect.objectContaining(originalHistoryState),
      '',
      `${window.location.origin}/auth/login?tracking=a%20b&theme=dark#/sso`,
    );

    form.unmount();
    form = renderForm();
    await act(async () => {
      await Promise.resolve();
    });
    expect(form.getByTestId(errorId)).toHaveTextContent(
      'Wire couldn’t open your local message storage. Please try logging in again.',
    );
    expect(doLogin).toHaveBeenCalledTimes(1);
    expect(finalizeSSOLogin).toHaveBeenCalledTimes(1);

    fireEvent.click(form.getByTestId(submitButtonId));

    await waitFor(() => {
      expect(doLogin).toHaveBeenCalledTimes(2);
      expect(finalizeSSOLogin).toHaveBeenCalledTimes(2);
    });
    expect(form.getByTestId(errorId)).toHaveTextContent(
      'Wire couldn’t open your local message storage. Please try logging in again.',
    );
    expect(warning).toHaveBeenCalledTimes(2);
    warning.mock.calls.forEach(warningCall => {
      expect(warningCall[1]).not.toContain('cause');
      expect(warningCall[2]).toBe(storageError);
    });
    warning.mockRestore();
  });

  it('shows invalid code or email error', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: true,
      },
    });
    const code = 'invalid-code';

    const {getByTestId, container} = renderSingleSignOnForm({
      component: (
        <SingleSignOnForm
          {...{
            doLogin: () => {
              return Promise.reject();
            },
          }}
        />
      ),
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          translate: translateForTest,
        }),
      ),
      store: mockStoreFactory()(initialRootState),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;

    expect(submitButton.disabled).toBe(true);

    fireEvent.change(codeOrEmailInput, {target: {value: code}});

    expect(submitButton.disabled).toBe(false);

    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    const errorMessage = getByTestId(errorId);
    expect(errorMessage.dataset.uieValue).toBe(ValidationError.FIELD.SSO_EMAIL_CODE.PATTERN_MISMATCH);
  });

  it('disallows email when domain discovery is disabled', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: false,
      },
    });
    const email = 'email@mail.com';

    const {getByTestId, container} = renderSingleSignOnForm({
      component: (
        <SingleSignOnForm
          {...{
            doLogin: () => {
              return Promise.reject();
            },
          }}
        />
      ),
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({
          fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
          translate: translateForTest,
        }),
      ),
      store: mockStoreFactory()(initialRootState),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;

    expect(submitButton.disabled).toBe(true);

    fireEvent.change(codeOrEmailInput, {target: {value: email}});

    expect(submitButton.disabled).toBe(false);

    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    const errorMessage = getByTestId(errorId);
    expect(errorMessage.dataset.uieValue).toBe(ValidationError.FIELD.SSO_CODE.PATTERN_MISMATCH);
  });

  it('successfully redirects with registered domain and permanent client', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: true,
      },
    });
    const email = ' mail@mail.com ';
    const inputHost = 'http://localhost:8080?test=true';
    const expectedHost = `/auth?${QUERY_KEY.DESTINATION_URL}=${encodeURIComponent(
      `${inputHost}&clienttype=permanent&sso_auto_login=true`,
    )}#${ROUTE.CUSTOM_ENV_REDIRECT}`;

    vi.spyOn(actionRoot.authAction, 'doGetDomainInfo').mockReturnValue(() => {
      return Promise.resolve({config_json_url: '', webapp_welcome_url: inputHost});
    });
    vi.spyOn(actionRoot.navigationAction, 'doNavigate').mockReturnValue(noop);
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    const {getByTestId, container} = renderSingleSignOnForm({
      component: (
        <SingleSignOnForm
          {...{
            doLogin: () => {
              return Promise.reject();
            },
          }}
        />
      ),
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
      ),
      store: mockStoreFactory()(initialRootState),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;

    expect(submitButton.disabled).toBe(true);

    fireEvent.change(codeOrEmailInput, {target: {value: email}});

    expect(submitButton.disabled).toBe(false);

    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    await waitFor(() => {
      expect(actionRoot.authAction.doGetDomainInfo).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    await waitFor(() => {
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledWith(expectedHost);
    });
  });

  it('successfully redirects with registered domain and temporary client', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: true,
      },
    });
    const email = ' mail@mail.com ';
    const inputHost = 'http://localhost:8080?test=true';
    const expectedHost = `/auth?${QUERY_KEY.DESTINATION_URL}=${encodeURIComponent(
      `${inputHost}&clienttype=temporary&sso_auto_login=true`,
    )}#${ROUTE.CUSTOM_ENV_REDIRECT}`;

    vi.spyOn(actionRoot.authAction, 'doGetDomainInfo').mockReturnValue(() => {
      return Promise.resolve({config_json_url: '', webapp_welcome_url: inputHost});
    });
    vi.spyOn(actionRoot.navigationAction, 'doNavigate').mockReturnValue(noop);
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    const {getByTestId, container} = renderSingleSignOnForm({
      component: (
        <SingleSignOnForm
          {...{
            doLogin: () => {
              return Promise.reject();
            },
          }}
        />
      ),
      rootProviderWrapperForTest: createRootProviderWrapperForTest(
        createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
      ),
      store: mockStoreFactory()({
        ...initialRootState,
        authState: {...initialRootState.authState, loginData: {clientType: ClientType.TEMPORARY}},
      }),
    });

    const codeOrEmailInput = getByTestId(codeOrEmailInputId) as HTMLInputElement;
    const submitButton = getByTestId(submitButtonId) as HTMLInputElement;
    const temporaryCheckbox = getByTestId(temporaryCheckboxId) as HTMLInputElement;

    expect(temporaryCheckbox.checked).toBe(true);
    expect(submitButton.disabled).toBe(true);

    fireEvent.change(codeOrEmailInput, {target: {value: email}});

    expect(submitButton.disabled).toBe(false);

    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    await waitFor(() => {
      expect(actionRoot.authAction.doGetDomainInfo).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    await waitFor(() => {
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledWith(expectedHost);
    });
  });

  it('stores the public computer choice in the shared login data', async () => {
    vi.spyOn(configurationSource, 'getConfig').mockReturnValue({
      FEATURE: {
        ENABLE_DOMAIN_DISCOVERY: true,
      },
    });
    vi.spyOn(actionRoot.authAction, 'pushLoginData').mockReturnValue(() => {
      return Promise.resolve();
    });

    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        translate: translateForTest,
      }),
    );

    const {getByTestId} = renderSingleSignOnForm({
      component: (
        <SingleSignOnForm
          doLogin={() => {
            return Promise.resolve();
          }}
        />
      ),
      rootProviderWrapperForTest: rootProviderWrapper,
      store: mockStoreFactory()(initialRootState),
    });

    fireEvent.click(getByTestId(temporaryCheckboxId));

    await waitFor(() => {
      expect(actionRoot.authAction.pushLoginData).toHaveBeenCalledWith({clientType: ClientType.TEMPORARY});
    });
  });
});

describe('SSO OAuth continuation', () => {
  afterEach(vi.restoreAllMocks);

  const originalUrl = window.location.href;

  afterEach(() => {
    window.history.replaceState({}, '', originalUrl);
  });

  it('returns to consent with the original request after successful SSO', async () => {
    const query =
      '?client_id=client&redirect_uri=https%3A%2F%2Fexample.com%2Fcallback&scope=read%3Aself&state=a%2Bb%26c&response_type=code&code_challenge=challenge&code_challenge_method=S256';
    window.history.replaceState({}, '', `#/sso${query}`);
    const historyPushSpy = vi.spyOn(history, 'pushState').mockImplementation(() => {
      return undefined;
    });
    const doLogin = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(actionRoot.authAction, 'validateSSOCode').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.authAction, 'doFinalizeSSOLogin').mockReturnValue(() => {
      return Promise.resolve();
    });

    const {getByTestId} = renderSingleSignOnForm({
      component: <SingleSignOnForm doLogin={doLogin} />,
      store: mockStoreFactory()(initialRootState),
    });
    fireEvent.change(getByTestId(codeOrEmailInputId), {
      target: {value: 'wire-cb6e4dfc-a4b0-4c59-a31d-303a7f5eb5ab'},
    });
    fireEvent.click(getByTestId(submitButtonId));

    await waitFor(() => {
      expect(historyPushSpy).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(String),
        `#${ROUTE.AUTHORIZE}${query}`,
      );
    });
    expect(doLogin).toHaveBeenCalledWith('cb6e4dfc-a4b0-4c59-a31d-303a7f5eb5ab');
  });
});
