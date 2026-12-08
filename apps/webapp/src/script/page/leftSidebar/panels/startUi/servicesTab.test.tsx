/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {act, render} from '@testing-library/react';
import {fn} from '@vitest/spy';
import {noop} from 'noop-esm';

import type {IntegrationRepository} from '../../../../repositories/integration/integrationRepository';
import {translateForTest} from '../../../../util/test/translateForTest';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../testSupport/rootContextTestSupport';

import {ServicesTab} from './servicesTab';

type TestTimerApi = Pick<typeof jest, 'useFakeTimers' | 'advanceTimersByTimeAsync' | 'useRealTimers'>;

const testTimerApi = (globalThis as typeof globalThis & {readonly vi?: TestTimerApi}).vi ?? jest;

describe('ServicesTab', () => {
  it('reports a rejected search when the debounce callback runs', async () => {
    testTimerApi.useFakeTimers();
    try {
      const searchError = new Error('Service search failed');
      const searchForServices = fn().mockRejectedValue(searchError);
      const integrationRepository = {
        services() {
          return [];
        },
        searchForServices,
      } as unknown as IntegrationRepository;
      const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
      const wrapper = createRootProviderWrapperForTest(
        createRootContextValueForTest({fireAndForgetInvoker, translate: translateForTest}),
      );

      render(
        <ServicesTab
          canManageServices={false}
          integrationRepository={integrationRepository}
          onClickService={noop}
          searchQuery="calendar"
        />,
        {wrapper},
      );
      expect(searchForServices).not.toHaveBeenCalled();

      await act(async () => {
        await testTimerApi.advanceTimersByTimeAsync(300);
      });

      expect(searchForServices).toHaveBeenCalledWith('calendar');
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [searchError]);
    } finally {
      testTimerApi.useRealTimers();
    }
  });
});
