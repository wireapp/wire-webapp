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
import '../../../../test/vitest/testIdAttributeTestSetup';

import './../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactCleanupTestSetup';
import './../../../../test/vitest/reactActTestSetup';

import {act, fireEvent, render, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import * as ReactRouter from 'react-router';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {HashRouter} from 'react-router';

import {SetEmail} from './setEmail';

import {actionRoot} from '../module/action';
import {ValidationError} from '../module/action/validationError';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {
  requireValueForTest,
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import en from '../../../i18n/en-US.json';
import {setStrings, translate} from '../../util/localizerUtil/translate';

const emailInputId = 'enter-email';
const verifyButtonId = 'do-verify-email';
const errorMessageId = 'error-message';

const defaultRootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

function renderSetEmail(store: ReturnType<ReturnType<typeof mockStoreFactory>>): ReturnType<typeof render> {
  setStrings({en});

  return render(<SetEmail />, {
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
}

describe('SetEmail', () => {
  afterEach(vi.restoreAllMocks);

  it('has disabled submit button as long as there is no input', async () => {
    const {getByTestId} = renderSetEmail(mockStoreFactory()(initialRootState));

    await waitFor(() => {
      return getByTestId(emailInputId);
    });
    const emailInput = getByTestId(emailInputId);
    const verifyButton = getByTestId(verifyButtonId) as HTMLButtonElement;

    expect(verifyButton.disabled).toBe(true);
    fireEvent.change(emailInput, {target: {value: 'e'}});

    expect(verifyButton.disabled).toBe(false);
  });

  it('handles invalid email', async () => {
    const {getByTestId, container} = renderSetEmail(mockStoreFactory()(initialRootState));

    await waitFor(() => {
      return getByTestId(emailInputId);
    });
    const emailInput = getByTestId(emailInputId);

    fireEvent.change(emailInput, {target: {value: 'e'}});
    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    await waitFor(() => {
      const errorMessage = getByTestId(errorMessageId);

      expect(errorMessage.dataset.uieValue).toBe(ValidationError.FIELD.EMAIL.TYPE_MISMATCH);
    });
  });

  it('trims the email', async () => {
    vi.spyOn(actionRoot.selfAction, 'doSetEmail').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(ReactRouter, 'useNavigate').mockReturnValue(vi.fn());

    const email = 'e@e.com';

    const {getByTestId} = renderSetEmail(mockStoreFactory()(initialRootState));

    await waitFor(() => {
      return getByTestId(emailInputId);
    });
    const emailInput = getByTestId(emailInputId);
    const verifyButton = getByTestId(verifyButtonId) as HTMLButtonElement;

    act(() => {
      fireEvent.change(emailInput, {target: {value: ` ${email} `}});

      fireEvent.click(verifyButton);
    });

    expect(actionRoot.selfAction.doSetEmail).toHaveBeenCalledWith(email);
  });
});
