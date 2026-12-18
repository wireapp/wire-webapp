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

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {act, render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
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

describe('ServicesTab', () => {
  it('reports a rejected search when the debounce callback runs', async () => {
    vi.useFakeTimers();
    try {
      const searchError = new Error('Service search failed');
      const searchForServices = vi.fn().mockRejectedValue(searchError);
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
        await vi.advanceTimersByTimeAsync(300);
      });

      expect(searchForServices).toHaveBeenCalledWith('calendar');
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [searchError]);
    } finally {
      vi.useRealTimers();
    }
  });
});
