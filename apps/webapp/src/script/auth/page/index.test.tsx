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

import '../../../../test/vitest/reactCleanupTestSetup';
import '../../../../test/vitest/webappLegacyTestSetup';

import '../../../../test/runnerFixtures/index.mocks';

import {act, render, waitFor} from '@testing-library/react';
import type {ReactNode} from 'react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';
import {HashRouter, Navigate} from 'react-router';
import {Maybe, task} from 'true-myth';
import {container} from 'tsyringe';

import type {MetaClient} from '../../core/client/clientService';
import {Core} from '../../service/coreSingleton';

import {Index} from './index';

import {Config} from '../../config';
import type {Configuration} from '../../config';
import {initialRootState} from '../module/reducer';
import {initialAuthState} from '../module/reducer/authReducer';
import {ROUTE} from '../route';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {getPrefixedSSOCode} from '../util/urlUtil';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';
import {setStrings, translate} from '../../util/localizerUtil/translate';

type RenderIndexOptions = {
  readonly component: ReactNode;
  readonly rootProviderWrapperForTest?: ReturnType<typeof createRootProviderWrapperForTest>;
  readonly store: ReturnType<ReturnType<typeof mockStoreFactory>>;
};

const defaultRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

function renderIndex(options: RenderIndexOptions): ReturnType<typeof render> {
  const {component, rootProviderWrapperForTest = defaultRootProviderWrapper, store} = options;
  setStrings({en});

  return render(component, {
    wrapper: ({children}) => {
      return (
        <HashRouter>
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
        </HashRouter>
      );
    },
  });
}

type ConfigurationOverrides = Omit<Partial<Configuration>, 'FEATURE'> & {
  readonly FEATURE: Partial<Configuration['FEATURE']>;
};

function createConfiguration(options: ConfigurationOverrides): Configuration {
  const defaultConfiguration = Config.getConfig();

  return {
    ...defaultConfiguration,
    ...options,
    FEATURE: {...defaultConfiguration.FEATURE, ...options.FEATURE},
  };
}

describe('when visiting the index page', () => {
  let configSpy: Pick<Mock<() => ReturnType<typeof Config.getConfig>>, 'mockReturnValue'>;

  beforeEach(() => {
    vi.clearAllMocks();
    configSpy = vi.spyOn(Config, 'getConfig').mockReturnValue(
      createConfiguration({
        APP_BASE: 'https://app.wire.com',
        BACKEND_NAME: 'mybrand',
        FEATURE: {
          ENABLE_ACCOUNT_REGISTRATION: true,
          ENABLE_DOMAIN_DISCOVERY: false,
          ENABLE_SSO: false,
        },
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('shows the logo', () => {
    const {getByTestId} = renderIndex({
      component: <Index />,
      store: mockStoreFactory()(initialRootState),
    });

    const logo = getByTestId('ui-wire-logo');
    expect(logo).not.toBeNull();
  });

  it.each([Maybe.just({id: 'existing-client'} as MetaClient), Maybe.nothing<MetaClient>()])(
    'navigates after automatic login only for an existing local client: %s',
    async localClient => {
      const configuration = Config.getConfig();
      configSpy.mockReturnValue({
        ...configuration,
        FEATURE: {...configuration.FEATURE, ENABLE_AUTO_LOGIN: true},
      });
      const getLocalClient = vi
        .spyOn(container.resolve(Core), 'getLocalClient')
        .mockReturnValue(task.resolve(localClient));
      const historyPush = vi.spyOn(history, 'pushState');
      const doInit = vi.fn().mockResolvedValue(undefined);
      const IndexComponent = Index.WrappedComponent;
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
      const rootProviderWrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
      );

      try {
        await act(async () => {
          renderIndex({
            component: <IndexComponent doInit={doInit} defaultSSOCode={undefined} />,
            rootProviderWrapperForTest: rootProviderWrapper,
            store: mockStoreFactory()(initialRootState),
          });
        });
        await fireAndForgetInvoker.waitUntilAllSettled();

        expect(getLocalClient).toHaveBeenCalled();
        if (localClient.isJust) {
          expect(historyPush).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.HISTORY_INFO}`);
        } else {
          expect(historyPush).not.toHaveBeenCalled();
        }
      } finally {
        getLocalClient.mockRestore();
        historyPush.mockRestore();
      }
    },
  );

  it('redirects to SSO login if default SSO code is set', async () => {
    const defaultSSOCode = 'default-a4b0-4c59-a31d-303a7f5eb5ab';

    renderIndex({
      component: <Index />,
      store: mockStoreFactory()({
        ...initialRootState,
        authState: {
          ...initialAuthState,
          ssoSettings: {
            default_sso_code: defaultSSOCode,
          },
        },
      }),
    });

    expect(Navigate).toHaveBeenCalledWith({to: `${ROUTE.SSO}/${getPrefixedSSOCode(defaultSSOCode)}`}, undefined);
  });

  it('shows the welcome text with default backend name', () => {
    const {getByTestId} = renderIndex({
      component: <Index />,
      store: mockStoreFactory()(initialRootState),
    });

    const welcomeText = getByTestId('welcome-text');
    expect(welcomeText.textContent).toBe('Welcome to mybrand!');
  });

  it('shows the welcome text with custom backend name', () => {
    const customBackendName = 'Test';

    configSpy.mockReturnValue(
      createConfiguration({
        APP_BASE: 'https://app.wire.com',
        BACKEND_NAME: customBackendName,
        FEATURE: {
          ENABLE_ACCOUNT_REGISTRATION: true,
        },
      }),
    );
    const {getByTestId} = renderIndex({
      component: <Index />,
      store: mockStoreFactory()(initialRootState),
    });

    const welcomeText = getByTestId('welcome-text');

    expect(welcomeText.textContent).toBe('Welcome to Test!');
  });

  it('navigates to login page when clicking login button', async () => {
    const historyPushSpy = vi.spyOn(history, 'pushState');

    const {getByTestId} = renderIndex({
      component: <Index />,
      store: mockStoreFactory()(initialRootState),
    });

    const loginButton = getByTestId('go-login');
    act(() => {
      loginButton.click();
    });

    await waitFor(() => {
      expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.LOGIN}`);
    });
  });

  it('navigates to SSO login page when clicking SSO login button', async () => {
    configSpy.mockReturnValue(
      createConfiguration({
        APP_BASE: 'https://app.wire.com',
        FEATURE: {
          ENABLE_DOMAIN_DISCOVERY: true,
          ENABLE_SSO: true,
        },
      }),
    );

    const historyPushSpy = vi.spyOn(history, 'pushState');

    const {getByTestId} = renderIndex({
      component: <Index />,
      store: mockStoreFactory()(initialRootState),
    });

    const ssoLogin = getByTestId('go-sso-login');
    expect(ssoLogin).not.toBeNull();
    act(() => {
      ssoLogin.click();
    });

    await waitFor(() => {
      expect(historyPushSpy).toHaveBeenCalledWith(expect.any(Object), expect.any(String), `#${ROUTE.SSO}`);
    });
  });

  describe('and the account registration is disabled', () => {
    beforeEach(() => {
      configSpy.mockReturnValue(
        createConfiguration({
          FEATURE: {
            ENABLE_ACCOUNT_REGISTRATION: false,
          },
        }),
      );
    });

    it('does not show create account button', () => {
      const {queryByTestId} = renderIndex({
        component: <Index />,
        store: mockStoreFactory()(initialRootState),
      });

      const createAccountButton = queryByTestId('go-set-account-type');
      expect(createAccountButton).toBeNull();
    });
  });

  describe('and the account registration is enabled', () => {
    beforeEach(() => {
      configSpy.mockReturnValue(
        createConfiguration({
          APP_BASE: 'https://app.wire.com',
          FEATURE: {
            ENABLE_ACCOUNT_REGISTRATION: true,
          },
        }),
      );
    });

    it('show create account button and navigates to account type selection on click', async () => {
      const historyPushSpy = vi.spyOn(history, 'pushState');

      const {getByTestId} = renderIndex({
        component: <Index />,
        store: mockStoreFactory()(initialRootState),
      });

      const createAccount = getByTestId('go-set-account-type');
      expect(createAccount).not.toBeNull();
      act(() => {
        createAccount.click();
      });

      await waitFor(() => {
        expect(historyPushSpy).toHaveBeenCalledWith(
          expect.any(Object),
          expect.any(String),
          `#${ROUTE.SET_ACCOUNT_TYPE}`,
        );
      });
    });
  });

  describe('and SSO & domain discovery is disabled', () => {
    beforeEach(() => {
      configSpy.mockReturnValue(
        createConfiguration({
          APP_BASE: 'https://app.wire.com',
          FEATURE: {
            ENABLE_DOMAIN_DISCOVERY: false,
            ENABLE_SSO: false,
          },
        }),
      );
    });

    it('does not show SSO login button', () => {
      const {queryByTestId} = renderIndex({
        component: <Index />,
        store: mockStoreFactory()(initialRootState),
      });

      expect(queryByTestId('go-sso-login')).toBeNull();
    });
  });

  describe('and SSO, domain discovery & account registration is disabled', () => {
    beforeEach(() => {
      configSpy.mockReturnValue(
        createConfiguration({
          APP_BASE: 'https://app.wire.com',
          FEATURE: {
            ENABLE_ACCOUNT_REGISTRATION: false,
            ENABLE_DOMAIN_DISCOVERY: false,
            ENABLE_SSO: false,
          },
        }),
      );
    });

    it('navigates directly to email login', async () => {
      renderIndex({
        component: <Index />,
        store: mockStoreFactory()(initialRootState),
      });

      expect(Navigate).toHaveBeenCalledWith({to: ROUTE.LOGIN}, undefined);
    });
  });
});
