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

/** @vitest-environment jsdom */

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';

import {fireEvent, render, type RenderResult} from '@testing-library/react';
import {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {noop} from 'noop-esm';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {HashRouter} from 'react-router';

import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {createRootContextValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {RootProvider} from '../../page/rootProvider';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {registerTestIdAttributeForEachTest} from '../../util/test/registerTestIdAttributeForEachTest';
import {translateForTest} from '../../util/test/translateForTest';

import englishMessages from '../../../i18n/en-US.json';

import {AccountForm} from './accountForm';

import {AUTH_ACTION} from '../module/action/creator/authActionCreator';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

type AuthStore = ReturnType<ReturnType<typeof mockStoreFactory>>;
type RenderAccountFormOptions = Readonly<{
  fireAndForgetInvoker?: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  store: AuthStore;
}>;

function renderAccountForm(options: RenderAccountFormOptions): RenderResult {
  const {fireAndForgetInvoker, store} = options;

  return render(
    <HashRouter>
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <RootProvider value={createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest})}>
          <Provider store={store}>
            <IntlProvider locale="en" messages={englishMessages}>
              <AccountForm onSubmit={noop} />
            </IntlProvider>
          </Provider>
        </RootProvider>
      </StyledApp>
    </HashRouter>,
  );
}

describe('when entering account data', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  let wrapper: RenderResult;

  const nameInput = (): HTMLInputElement => {
    return wrapper.getByTestId('enter-name') as HTMLInputElement;
  };
  const doNextButton = (): HTMLButtonElement => {
    return wrapper.getByTestId('do-next') as HTMLButtonElement;
  };
  const validationErrorMessage = (): HTMLElement => {
    return wrapper.getByTestId('error-message');
  };

  describe('the submit button', () => {
    it('is disabled if input is insufficient', () => {
      wrapper = renderAccountForm({
        store: mockStoreFactory()({
          ...initialRootState,
          authState: {
            account: {
              email: '',
              name: '',
              password: '',
            },
          },
        }),
      });

      expect(doNextButton().disabled).toBe(true);
    });

    it('is enabled when data is prefilled', () => {
      wrapper = renderAccountForm({
        store: mockStoreFactory()({
          ...initialRootState,
          authState: {
            account: {
              email: 'email@email.com',
              name: 'name',
              password: 'Ab1!Ab1!Ab1!Ab1!Ab1!',
              termsAccepted: true,
            },
          },
        }),
      });

      expect(doNextButton().disabled).toBe(false);
    });
  });

  describe('an error message', () => {
    it('appears if too few characters are entered in the name field', () => {
      const expectedName = 'M';
      const expectedErrorMessage = 'Enter a name with at least 2 characters';

      wrapper = renderAccountForm({
        store: mockStoreFactory()({
          ...initialRootState,
          authState: {
            account: {
              email: 'email@email.com',
              name: '',
              password: 'Ab1!Ab1!Ab1!Ab1!Ab1!',
              termsAccepted: true,
            },
          },
        }),
      });

      expect(doNextButton().disabled).toBe(true);
      fireEvent.change(nameInput(), {target: {value: expectedName}});

      expect(nameInput().value).toBe(expectedName);
      expect(doNextButton().disabled).toBe(false);
      fireEvent.submit(doNextButton());

      expect(validationErrorMessage().innerHTML).toContain(expectedErrorMessage);
    });

    it('appears when input gets trimmed', () => {
      const actualName = 'M ';
      const expectedName = 'M ';
      const expectedErrorMessage = 'Enter a name with at least 2 characters';

      wrapper = renderAccountForm({
        store: mockStoreFactory()({
          ...initialRootState,
          authState: {
            account: {
              email: 'email@email.com',
              name: '',
              password: 'Ab1!Ab1!Ab1!Ab1!Ab1!',
              termsAccepted: true,
            },
          },
        }),
      });

      expect(doNextButton().disabled).toBe(true);
      fireEvent.change(nameInput(), {target: {value: actualName}});

      expect(nameInput().value).toBe(expectedName);
      expect(doNextButton().disabled).toBe(false);
      fireEvent.submit(doNextButton());

      expect(validationErrorMessage().innerHTML).toContain(expectedErrorMessage);
    });

    it('from a previous submit is cleared when submitting again', async () => {
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
      const store = mockStoreFactory()({
        ...initialRootState,
        authState: {
          account: {
            email: 'new-email@email.com',
            name: 'name',
            password: 'Ab1!Ab1!Ab1!Ab1!Ab1!',
            termsAccepted: true,
          },
          error: new BackendError('The given e-mail address is in use.', BackendErrorLabel.KEY_EXISTS, 409),
        },
      });
      wrapper = renderAccountForm({fireAndForgetInvoker, store});

      try {
        fireEvent.change(wrapper.getByTestId('enter-confirm-password'), {target: {value: 'mismatch'}});
        fireEvent.submit(doNextButton());
      } finally {
        await fireAndForgetInvoker.waitUntilAllSettled();
      }

      expect(store.getActions()).toContainEqual({type: AUTH_ACTION.AUTH_RESET_ERROR});
    });
  });
});
