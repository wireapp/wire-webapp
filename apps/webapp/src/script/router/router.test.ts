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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {createFireAndForgetInvoker, type FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {waitFor} from '@testing-library/react';

import {SidebarTabs, useSidebarStore} from '../page/leftSidebar/panels/conversations/useSidebarStore';

import {configureRouterClock, configureRoutes, navigate, setHistoryParam} from './router';

function createTestFireAndForgetInvoker(): FireAndForgetInvoker {
  return createFireAndForgetInvoker({
    reportError() {
      return undefined;
    },
  });
}

function configureTestRoutes(routeDefinitions: Parameters<typeof configureRoutes>[0]['routeDefinitions']): void {
  configureRoutes({routeDefinitions, fireAndForgetInvoker: createTestFireAndForgetInvoker()});
}

describe('Router', () => {
  afterEach(() => {
    window.location.hash = '#';
  });

  describe('configureRoutes', () => {
    it('parse the current URL when instantiated', () => {
      const routes = {'/conv': jest.fn()};

      window.location.hash = '#/conv';
      configureTestRoutes(routes);

      expect(routes['/conv']).toHaveBeenCalled();
    });

    it('reports route handler failures through the configured invoker', async () => {
      const error = new Error('route failed');
      const reportError = jest.fn();
      const fireAndForgetInvoker = createFireAndForgetInvoker({reportError});
      const unhandledRejectionReasons: unknown[] = [];
      function recordUnhandledRejection(reason: unknown): void {
        unhandledRejectionReasons.push(reason);
      }

      process.on('unhandledRejection', recordUnhandledRejection);
      try {
        configureRoutes({
          routeDefinitions: {
            '/': async () => {
              throw error;
            },
          },
          fireAndForgetInvoker,
        });

        await fireAndForgetInvoker.waitUntilAllSettled();
        await new Promise<void>(resolve => {
          window.setTimeout(resolve, 0);
        });

        expect(reportError).toHaveBeenCalledWith(error);
        expect(unhandledRejectionReasons).toEqual([]);
      } finally {
        process.off('unhandledRejection', recordUnhandledRejection);
      }
    });

    it('keeps one stable hash listener when routes are configured more than once', async () => {
      window.location.hash = '#/conversation/uuid';
      await new Promise<void>(resolve => {
        window.setTimeout(resolve, 0);
      });

      const firstInvoker = createTestFireAndForgetInvoker();
      const secondInvoker = createTestFireAndForgetInvoker();
      const firstRoute = jest.fn();
      const secondRoute = jest.fn();

      configureRoutes({routeDefinitions: {'/conversation/:id': firstRoute}, fireAndForgetInvoker: firstInvoker});
      configureRoutes({routeDefinitions: {'/conversation/:id': secondRoute}, fireAndForgetInvoker: secondInvoker});
      firstRoute.mockClear();
      secondRoute.mockClear();

      window.dispatchEvent(new Event('hashchange'));
      await Promise.all([firstInvoker.waitUntilAllSettled(), secondInvoker.waitUntilAllSettled()]);

      expect(firstRoute).not.toHaveBeenCalled();
      expect(secondRoute).toHaveBeenCalledTimes(1);
    });
  });

  describe('navigate', () => {
    it('allows to navigate to specific url and call the associated handler', () => {
      const routes = {conversation: jest.fn(), user: jest.fn()};

      configureTestRoutes({
        '/conversation/:id': routes.conversation,
        '/user/:id': routes.user,
      });

      navigate('/nomatch');

      expect(routes.conversation).not.toHaveBeenCalled();
      expect(routes.user).not.toHaveBeenCalled();

      navigate('/conversation/uuid');

      expect(routes.conversation).toHaveBeenCalled();
      expect(routes.user).not.toHaveBeenCalled();

      navigate('/user/uuid');

      expect(routes.user).toHaveBeenCalled();
    });

    it('evaluates an unchanged conversation route only once', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);

      window.location.hash = '#/conversation/conversation-id';
      const conversationRoute = jest.fn();
      configureTestRoutes({'/conversation/:id': conversationRoute});
      conversationRoute.mockClear();

      navigate('/conversation/conversation-id');
      deterministicClock.advanceByMilliseconds(0);

      expect(conversationRoute).toHaveBeenCalledTimes(1);
    });
  });

  describe('hash change event listener', () => {
    it('triggers routing when a hashchange event is triggered', async () => {
      const handlers = {conversation: jest.fn()};

      configureTestRoutes({'/conversation/:id': handlers.conversation});

      expect(handlers.conversation).not.toHaveBeenCalled();

      window.location.hash = '#/conversation/uuid';

      await waitFor(() => {
        expect(handlers.conversation).toHaveBeenCalled();
      });
    });
  });

  describe('setHistoryParam', () => {
    it('sets the window location hash with the provided path', () => {
      setHistoryParam('/test-path');
      expect(window.location.hash).toBe('#/test-path');
    });

    it('handles paths with or without leading slash', () => {
      setHistoryParam('test-path');
      expect(window.location.hash).toBe('#test-path');

      setHistoryParam('/test-path');
      expect(window.location.hash).toBe('#/test-path');
    });

    it('forces route re-evaluation when the hash is already at the target path', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);

      const routes = {'/': jest.fn()};
      configureTestRoutes(routes);
      routes['/'].mockClear();
      window.location.hash = '#/';

      // Hash is already '/', so the browser won't fire a native hashchange event -
      // setHistoryParam must force route re-evaluation itself.
      setHistoryParam('/');
      expect(routes['/']).not.toHaveBeenCalled();

      deterministicClock.advanceByMilliseconds(0);
      expect(routes['/']).toHaveBeenCalledTimes(1);
    });

    it('does not force route re-evaluation when the hash actually changes', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);

      const routes = {'/': jest.fn(), '/other': jest.fn()};
      configureTestRoutes(routes);
      routes['/'].mockClear();

      setHistoryParam('/other');

      deterministicClock.advanceByMilliseconds(0);
      expect(routes['/']).not.toHaveBeenCalled();
    });

    it('does not force route re-evaluation for an unchanged conversation hash', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);

      const conversationRoute = jest.fn();
      configureTestRoutes({'/conversation/:id': conversationRoute});
      window.location.hash = '#/conversation/conversation-id';
      conversationRoute.mockClear();

      setHistoryParam('/conversation/conversation-id');
      deterministicClock.advanceByMilliseconds(0);

      expect(conversationRoute).not.toHaveBeenCalled();
    });

    it('skips deferred root re-evaluation if the sidebar leaves the conversation list', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);
      useSidebarStore.getState().setCurrentTab(SidebarTabs.RECENT);

      const rootRoute = jest.fn();
      configureTestRoutes({'/': rootRoute});
      rootRoute.mockClear();
      window.location.hash = '#/';

      setHistoryParam('/');
      useSidebarStore.getState().setCurrentTab(SidebarTabs.CONNECT);
      deterministicClock.advanceByMilliseconds(0);

      expect(rootRoute).not.toHaveBeenCalled();
    });

    it('does not evaluate the unchanged root route twice through navigate', () => {
      const deterministicClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      configureRouterClock(deterministicClock);
      useSidebarStore.getState().setCurrentTab(SidebarTabs.RECENT);

      const rootRoute = jest.fn();
      configureTestRoutes({'/': rootRoute});
      rootRoute.mockClear();
      window.location.hash = '#/';

      navigate('/');
      expect(rootRoute).not.toHaveBeenCalled();

      deterministicClock.advanceByMilliseconds(0);
      expect(rootRoute).toHaveBeenCalledTimes(1);
    });
  });
});
