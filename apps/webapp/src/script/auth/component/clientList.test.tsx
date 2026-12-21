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

import '../../../../test/vitest/testIdAttributeTestSetup';

import '../../../../test/vitest/intersectionObserverTestSetup';

import 'core-js/full/reflect';

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';

import {afterEach, describe, expect, it, vi} from 'vitest';
import {fireEvent, render, waitFor} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {HashRouter} from 'react-router';
import {ClientClassification} from '../../apiClient/client/clientClassification';
import {ClientType} from '../../apiClient/client/clientType';

import {ClientList} from './clientList';

import {actionRoot} from '../module/action';
import {initialRootState} from '../module/reducer';
import {ROUTE} from '../route';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {setStrings, translate} from '../../util/localizerUtil/translate';

const defaultRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

const queries = [
  '',
  '?scope=read%3Aself&client_id=test&state=a%2Bb&code_challenge=challenge&code_challenge_method=S256',
  '?client_id=test&scope=read%3Aself&state=a%2Bb&code_challenge=challenge&code_challenge_method=S256',
];

describe('ClientList device-limit recovery', () => {
  const originalUrl = window.location.href;
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', originalUrl);
  });

  it.each(queries)('continues after device removal with the original request (%s)', async query => {
    window.history.replaceState({}, '', `#${ROUTE.CLIENTS}${query}`);
    const push = vi.spyOn(history, 'pushState');
    vi.spyOn(actionRoot.clientAction, 'doRemoveClient').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.clientAction, 'doInitializeClient').mockReturnValue(() => {
      return Promise.resolve();
    });
    const store = mockStoreFactory()({
      ...initialRootState,
      selfState: {
        ...initialRootState.selfState,
        self: {...initialRootState.selfState.self, sso_id: {subject: 'sso-user', tenant: 'test-tenant'}},
      },
      clientState: {
        ...initialRootState.clientState,
        clients: [
          {
            id: 'old-device',
            capabilities: [],
            cookie: 'test-cookie',
            mls_public_keys: {},
            type: ClientType.PERMANENT,
            time: '2026-01-01T00:00:00Z',
            model: 'Old browser',
            class: ClientClassification.DESKTOP,
          },
        ],
      },
    });
    setStrings({en});
    const {getByTestId} = render(<ClientList />, {
      wrapper: ({children}) => {
        return (
          <HashRouter>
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
          </HashRouter>
        );
      },
    });
    fireEvent.click(getByTestId('do-remove-device'));

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(String),
        `#${query.length > 0 ? ROUTE.AUTHORIZE + query : ROUTE.HISTORY_INFO}`,
      );
    });
    expect(actionRoot.clientAction.doRemoveClient).toHaveBeenCalledWith('old-device', undefined);
    expect(actionRoot.clientAction.doInitializeClient).toHaveBeenCalledTimes(1);
  });
});
