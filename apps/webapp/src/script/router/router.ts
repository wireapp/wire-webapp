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

import {createClock, type Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isEmptyArray, isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {match} from 'path-to-regexp';

import {isConversationListTab, useSidebarStore} from '../page/leftSidebar/panels/conversations/useSidebarStore';

type Routes = Record<string, ((...args: any[]) => void | Promise<void>) | null>;

const defaultRoute: Routes = {
  // do nothing if url was not matched
  '*': null,
};

let routerClock: Clock = createClock();

export const configureRouterClock = (clock: Clock): void => {
  routerClock = clock;
};

let routes: Routes = {};
let fireAndForgetInvoker: FireAndForgetInvoker | undefined;
let hasRegisteredRouteChangeListener = false;

/**
 * Matches the current URL path against configured routes and triggers the appropriate handler.
 */
const parseRoute = (): void | Promise<void> => {
  const pathFromHash = window.location.hash.replace('#', '');
  const currentPath = isNonEmptyString(pathFromHash) ? pathFromHash : '/';

  const exactMatch = routes[currentPath];
  if (!isNullOrUndefined(exactMatch)) {
    return exactMatch();
  }

  for (const [pattern, handler] of Object.entries(routes)) {
    if (pattern === '*') {
      continue;
    }

    try {
      const matcher = match(pattern, {decode: decodeURIComponent});
      const result = matcher(currentPath);

      if (result === false || isNullOrUndefined(handler)) {
        continue;
      }

      const params = result.params;
      const paramNames = Object.keys(params);

      // Handle wildcard parameter
      if (
        paramNames.some(name => {
          return name.startsWith('*');
        })
      ) {
        const wildcardName = paramNames.find(name => {
          return name.startsWith('*');
        });
        if (isNonEmptyString(wildcardName)) {
          const segments = params[wildcardName];
          return handler(
            ...Object.values(params).filter(param => {
              return param !== segments;
            }),
            segments,
          );
        }
      }

      // Handle optional parameters
      if (isEmptyArray(paramNames)) {
        return handler(params);
      }

      const paramValues = paramNames.map(name => {
        return params[name];
      });
      return handler(...paramValues);
    } catch (error: unknown) {
      console.error('Error matching pattern:', pattern, error);
      continue;
    }
  }

  return routes['*']?.();
};

function handleRouteChange(): void {
  if (isUndefined(fireAndForgetInvoker)) {
    return;
  }

  fireAndForgetInvoker.fireAndForget(async () => {
    await parseRoute();
  });
}

type ConfigureRoutesOptions = {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly routeDefinitions: Routes;
};

export function configureRoutes(options: ConfigureRoutesOptions): void {
  const {fireAndForgetInvoker: configuredFireAndForgetInvoker, routeDefinitions} = options;
  routes = {...defaultRoute, ...routeDefinitions};
  fireAndForgetInvoker = configuredFireAndForgetInvoker;

  if (!hasRegisteredRouteChangeListener) {
    window.addEventListener('hashchange', handleRouteChange);
    hasRegisteredRouteChangeListener = true;
  }

  handleRouteChange();
}

export const navigate = (path: string): void => {
  const isDeferred = setHistoryParam(path);
  if (!isDeferred) {
    handleRouteChange();
  }
};

export const setHistoryParam = (path: string): boolean => {
  const hashUnchanged = window.location.hash === `#${path}`;
  window.location.hash = path;

  const shouldDefer = hashUnchanged && path === '/' && isConversationListTab(useSidebarStore.getState().currentTab);

  if (shouldDefer) {
    // Setting the hash to its current value does not fire a native `hashchange` event, so route
    // handlers that rely on it (e.g. re-showing the most recent conversation) would otherwise
    // never run. Force route re-evaluation async, matching the timing of a real hashchange, so
    // callers that synchronously update content state right after calling this still take effect
    // first.
    if (isUndefined(fireAndForgetInvoker)) {
      return shouldDefer;
    }

    routerClock.setTimeout(() => {
      if (!isConversationListTab(useSidebarStore.getState().currentTab)) {
        return;
      }
      handleRouteChange();
    }, 0);
  }

  return shouldDefer;
};
