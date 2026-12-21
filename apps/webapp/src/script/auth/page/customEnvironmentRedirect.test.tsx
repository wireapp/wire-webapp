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

import '../../../../test/vitest/reactCleanupTestSetup';
import '../../../../test/vitest/webappLegacyTestSetup';

import {act, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {noop} from 'noop-esm';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import * as ReactRouter from 'react-router';

import {CustomEnvironmentRedirect} from './customEnvironmentRedirect';

import {actionRoot} from '../module/action';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../util/localizerUtil/translate';

const defaultRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

type MockedURLSearchParamsInstance = URLSearchParams & {get(): string};
type MockedURLSearchParamsConstructor = new () => MockedURLSearchParamsInstance;

function createMockedURLSearchParams(value: string): MockedURLSearchParamsConstructor {
  return class MockedURLSearchParams extends window.URLSearchParams {
    constructor() {
      super();
    }

    get(): string {
      return value;
    }
  };
}
describe('CustomEnvironmentRedirect', () => {
  afterEach(vi.restoreAllMocks);

  it('redirects to the given url after some time', async () => {
    const expectedHost = 'http://localhost:8080?test=true&clienttype=permanent&sso_auto_login=true';
    const originalURLSearchParams = window.URLSearchParams;
    vi.useFakeTimers();
    try {
      window.URLSearchParams = createMockedURLSearchParams(expectedHost);
      vi.spyOn(actionRoot.navigationAction, 'doNavigate').mockReturnValue(noop);
      const store = mockStoreFactory()(initialRootState);
      setStrings({en});
      render(<CustomEnvironmentRedirect />, {
        wrapper: ({children}) => {
          return (
            <ReactRouter.HashRouter>
              <ThemeProvider>
                {defaultRootProviderWrapper({
                  children: (
                    <Provider store={store}>
                      <IntlProvider locale="en" messages={en}>
                        {children}
                      </IntlProvider>
                    </Provider>
                  ),
                })}
              </ThemeProvider>
            </ReactRouter.HashRouter>
          );
        },
      });

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledTimes(0);
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledWith(expectedHost);
    } finally {
      vi.useRealTimers();
      window.URLSearchParams = originalURLSearchParams;
    }
  });
});
