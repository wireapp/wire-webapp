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

import {afterEach, describe, expect, it, vi} from 'vitest';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';

import {SidebarTabs, useSidebarStore} from '../page/leftSidebar/panels/conversations/useSidebarStore';
import {createExecutingFireAndForgetInvokerForTest} from '../commons/util/testUtils';

import {configureRouterClock, configureRoutes, setHistoryParam} from './router';

describe('deferred root route evaluation', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '#');
  });

  it('re-evaluates the root route after it is configured before the deferred turn', async () => {
    const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    configureRouterClock(deterministicClock);
    window.history.replaceState(null, '', '#/');
    useSidebarStore.getState().setCurrentTab(SidebarTabs.RECENT);

    const isDeferred = setHistoryParam('/');
    const rootRoute = vi.fn();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    configureRoutes({routeDefinitions: {'/': rootRoute}, fireAndForgetInvoker});
    rootRoute.mockClear();

    deterministicClock.advanceByMilliseconds(0);
    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(isDeferred).toBe(true);
    expect(rootRoute).toHaveBeenCalledTimes(1);
  });
});
