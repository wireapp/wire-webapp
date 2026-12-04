/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import {Lifecycle, type DependencyContainer, type InjectionToken} from 'tsyringe';

import type {APIClient} from '../../service/apiClientSingleton';
import type {Core} from '../../service/coreSingleton';

export type ApplicationTestServiceRegistrationOptions = {
  readonly apiClientToken: InjectionToken<APIClient>;
  readonly container: DependencyContainer;
  readonly coreToken: InjectionToken<Core>;
  readonly createApiClient: () => APIClient;
  readonly createCore: (apiClient: APIClient) => Core;
};

export function registerApplicationTestServices(options: ApplicationTestServiceRegistrationOptions): () => void {
  const {apiClientToken, container, coreToken, createApiClient, createCore} = options;
  const apiClientFactoryToken = Symbol('test API client factory');
  const coreFactoryToken = Symbol('test Core factory');
  const apiClients = new Set<APIClient>();

  container.register(apiClientFactoryToken, {
    useFactory: () => {
      const apiClient = createApiClient();
      apiClients.add(apiClient);

      return apiClient;
    },
  });
  container.register(apiClientToken, {useToken: apiClientFactoryToken}, {lifecycle: Lifecycle.Singleton});
  container.register(coreFactoryToken, {
    useFactory: dependencyContainer => {
      return createCore(dependencyContainer.resolve(apiClientToken));
    },
  });
  container.register(coreToken, {useToken: coreFactoryToken}, {lifecycle: Lifecycle.Singleton});

  return function disposeApplicationTestServices(): void {
    apiClients.forEach(apiClient => {
      apiClient.dispose();
    });
  };
}
