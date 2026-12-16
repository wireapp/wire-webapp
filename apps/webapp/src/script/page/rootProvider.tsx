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

import {ReactNode, ReactElement, createContext, useContext, useMemo} from 'react';

import type {Clock} from '@enormora/clock/clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNull} from '@sindresorhus/is';
import type {Maybe} from 'true-myth';

import type {StartupFeatureToggleName} from '../featureToggles/startupFeatureToggleNames';
import type {ApplicationLogDownload} from '../logger/applicationLogDownload';
import type {Translate} from '../util/localizerUtil/translationTypes';
import type {MainViewModel} from '../viewModel/mainViewModel';

export type ApplicationNavigation = {
  readonly currentPathname: string;
  readonly currentSearch: string;
  readonly currentHash: string;
  readonly navigateTo: (url: string) => void;
};

export type RootContextValue = {
  readonly downloadApplicationLogs: Maybe<ApplicationLogDownload>;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly mainViewModel: MainViewModel;
  readonly clock: Clock;
  readonly doesApplicationNeedForceReload: boolean;
  readonly isFeatureToggleEnabled: (featureName: StartupFeatureToggleName) => boolean;
  readonly applicationNavigation: ApplicationNavigation;
  readonly translate: Translate;
};

export const RootContext = createContext<RootContextValue | null>(null);

interface RootProviderProps {
  children?: ReactNode;
  value: RootContextValue;
}

export function RootProvider(properties: RootProviderProps): ReactElement {
  const {value, children} = properties;

  const rootContextValue = useMemo(() => {
    return value;
  }, [value]);

  return <RootContext.Provider value={rootContextValue}>{children}</RootContext.Provider>;
}

export function useApplicationContext(): RootContextValue {
  const applicationContextOrNull = useContext(RootContext);

  if (isNull(applicationContextOrNull)) {
    throw new Error('RootContext has not been set');
  }

  return applicationContextOrNull;
}

export function useMainViewModel(): MainViewModel {
  const applicationContext = useApplicationContext();

  return applicationContext.mainViewModel;
}
