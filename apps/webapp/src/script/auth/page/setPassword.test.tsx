/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {fireEvent, render, waitFor, type RenderResult} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {HashRouter} from 'react-router';

import {RootProvider} from '../../page/rootProvider';
import {createRootContextValueForTest, requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {registerTestIdAttributeForEachTest} from '../../util/test/registerTestIdAttributeForEachTest';
import {translateForTest} from '../../util/test/translateForTest';

import englishMessages from '../../../i18n/en-US.json';

import {SetPassword} from './setPassword';

import {ValidationError} from '../module/action/validationError';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

const passwordInputId = 'enter-password';
const setPasswordButtonId = 'do-set-password';
const errorMessageId = 'error-message';

function renderSetPassword(): RenderResult {
  return render(
    <HashRouter>
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <RootProvider value={createRootContextValueForTest({translate: translateForTest})}>
          <Provider store={mockStoreFactory()(initialRootState)}>
            <IntlProvider locale="en" messages={englishMessages}>
              <SetPassword />
            </IntlProvider>
          </Provider>
        </RootProvider>
      </StyledApp>
    </HashRouter>,
  );
}

describe('SetPassword', () => {
  registerTestIdAttributeForEachTest({beforeEach, afterEach, testIdAttribute: 'data-uie-name'});

  it('has disabled submit button as long as there is no input', () => {
    const {getByTestId} = renderSetPassword();

    const passwordInput = getByTestId(passwordInputId);
    const setPasswordButton = getByTestId(setPasswordButtonId) as HTMLButtonElement;

    expect(setPasswordButton.disabled).toBe(true);
    fireEvent.change(passwordInput, {target: {value: 'e'}});

    expect(setPasswordButton.disabled).toBe(false);
  });

  it('handles invalid password', async () => {
    const {getByTestId, container} = renderSetPassword();

    const passwordInput = getByTestId(passwordInputId);

    fireEvent.change(passwordInput, {target: {value: 'e'}});
    fireEvent.submit(requireValueForTest(container.querySelector('form')));

    await waitFor(() => {
      const errorMessage = getByTestId(errorMessageId);
      expect(errorMessage.dataset.uieValue).toBe(ValidationError.FIELD.PASSWORD.PATTERN_MISMATCH);
    });
  });
});
