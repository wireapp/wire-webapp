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

import {act} from '@testing-library/react';
import {restoreAllMocks, spyOn} from '@vitest/spy';
import {noop} from 'noop-esm';

import {CustomEnvironmentRedirect} from './customEnvironmentRedirect';

import {actionRoot} from '../module/action';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {mountComponent} from '../util/test/testUtil';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'advanceTimersByTime' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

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
  afterEach(restoreAllMocks);

  it('redirects to the given url after some time', async () => {
    const expectedHost = 'http://localhost:8080?test=true&clienttype=permanent&sso_auto_login=true';
    const originalURLSearchParams = window.URLSearchParams;
    testTimerApi.useFakeTimers();
    try {
      window.URLSearchParams = createMockedURLSearchParams(expectedHost);
      spyOn(actionRoot.navigationAction, 'doNavigate').mockReturnValue(noop);
      mountComponent(<CustomEnvironmentRedirect />, mockStoreFactory()(initialRootState));

      act(() => {
        testTimerApi.advanceTimersByTime(1000);
      });
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledTimes(0);
      act(() => {
        testTimerApi.advanceTimersByTime(5000);
      });
      expect(actionRoot.navigationAction.doNavigate).toHaveBeenCalledWith(expectedHost);
    } finally {
      testTimerApi.useRealTimers();
      window.URLSearchParams = originalURLSearchParams;
    }
  });
});
