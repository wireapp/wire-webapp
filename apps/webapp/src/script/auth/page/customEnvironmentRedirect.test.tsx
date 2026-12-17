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

/** @vitest-environment jsdom */

import '../../../../test/vitest/reactCleanupTestSetup';

import '../../../../test/vitest/webappLegacyTestSetup';

import {act} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {noop} from 'noop-esm';

import {CustomEnvironmentRedirect} from './customEnvironmentRedirect';

import {actionRoot} from '../module/action';
import {initialRootState} from '../module/reducer';
import {mockStoreFactory} from '../util/test/mockStoreFactory';
import {mountComponent} from '../util/test/testUtil';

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
      mountComponent(<CustomEnvironmentRedirect />, mockStoreFactory()(initialRootState));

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
