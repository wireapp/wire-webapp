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

import '../../../../test/vitest/reactActTestSetup';

import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {IntlProvider} from 'react-intl';
import {Provider} from 'react-redux';
import {MemoryRouter} from 'react-router';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {RootProvider} from '../../page/rootProvider';
import {createRootContextValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../util/test/translateForTest';

import englishMessages from '../../../i18n/en-US.json';

import {actionRoot} from '../module/action';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';

import {SetHandle} from './setHandle';

type RenderSetHandleOptions = Readonly<{
  fireAndForgetInvoker: FireAndForgetInvoker;
  store: ReturnType<ReturnType<typeof mockStoreFactory>>;
}>;

function renderSetHandle(options: RenderSetHandleOptions): void {
  const {fireAndForgetInvoker: activeFireAndForgetInvoker, store} = options;

  render(
    <MemoryRouter initialEntries={[{pathname: '/', state: {isNewAccount: true}}]}>
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <RootProvider
          value={createRootContextValueForTest({
            fireAndForgetInvoker: activeFireAndForgetInvoker,
            translate: translateForTest,
          })}
        >
          <Provider store={store}>
            <IntlProvider locale="en" messages={englishMessages}>
              <SetHandle />
            </IntlProvider>
          </Provider>
        </RootProvider>
      </StyledApp>
    </MemoryRouter>,
  );
}

describe('SetHandle', () => {
  let fireAndForgetInvoker: FireAndForgetInvoker | undefined;

  beforeEach(() => {
    fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  });

  afterEach(async () => {
    try {
      if (fireAndForgetInvoker !== undefined) {
        await fireAndForgetInvoker.waitUntilAllSettled();
      }
    } finally {
      vi.restoreAllMocks();
      cleanup();
      fireAndForgetInvoker = undefined;
    }
  });

  it('has disabled submit button as long as there is no input', async () => {
    const activeFireAndForgetInvoker = fireAndForgetInvoker;
    if (activeFireAndForgetInvoker === undefined) {
      throw new Error('Expected the SetHandle test invoker to be available');
    }

    vi.spyOn(actionRoot.selfAction, 'doGetConsents').mockReturnValue(() => {
      return Promise.resolve();
    });
    vi.spyOn(actionRoot.userAction, 'checkHandles').mockReturnValue(() => {
      return Promise.resolve('');
    });
    const store = mockStoreFactory()(initialRootState);
    renderSetHandle({fireAndForgetInvoker: activeFireAndForgetInvoker, store});

    await act(async () => {
      await activeFireAndForgetInvoker.waitUntilAllSettled();
    });

    const handleInput = screen.getByRole('textbox');
    const submitButton = screen.getByRole('button') as HTMLButtonElement;

    expect(submitButton.disabled).toBe(true);
    fireEvent.change(handleInput, {target: {value: 'e'}});

    expect(submitButton.disabled).toBe(false);
  });

  it('trims the handle', async () => {
    const activeFireAndForgetInvoker = fireAndForgetInvoker;
    if (activeFireAndForgetInvoker === undefined) {
      throw new Error('Expected the SetHandle test invoker to be available');
    }

    vi.spyOn(actionRoot.userAction, 'checkHandles').mockReturnValue(() => {
      return Promise.resolve('');
    });
    vi.spyOn(actionRoot.selfAction, 'doGetConsents').mockReturnValue(() => {
      return Promise.resolve();
    });
    const setHandleAction = vi.spyOn(actionRoot.selfAction, 'setHandle').mockReturnValue(() => {
      return Promise.reject(new Error('Stop before navigation'));
    });

    const store = mockStoreFactory()(initialRootState);
    renderSetHandle({fireAndForgetInvoker: activeFireAndForgetInvoker, store});

    await act(async () => {
      await activeFireAndForgetInvoker.waitUntilAllSettled();
    });

    const handleInput = screen.getByRole('textbox');
    fireEvent.change(handleInput, {target: {value: ' handle '}});
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(setHandleAction).toHaveBeenCalledWith('handle');
  });
});
