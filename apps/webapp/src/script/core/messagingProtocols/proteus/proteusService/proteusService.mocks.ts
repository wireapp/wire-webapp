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

import {CoreCryptoWrapper} from './cryptoClient/coreCryptoWrapper/coreCryptoWrapper';
import type {CryptoClient} from './cryptoClient/cryptoClient.types';
import {ProteusService} from './proteusService';

import {APIClient} from '../../../../apiClient/apiClient';
import {ClientType} from '../../../../apiClient/client/clientType';
import {nodePlatform} from '../../../../apiClient/shims/node/platform';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../../commons/util/testUtils';
import {getUUID} from '../../../test/payloadHelper';
import {createMemoryEngine} from '../../../test/storeHelper';

const createdApiClients: APIClient[] = [];

export const buildProteusService = async (): Promise<
  [ProteusService, {apiClient: APIClient; cryptoClient: CryptoClient}]
> => {
  const apiClient = new APIClient({
    platform: nodePlatform,
    urls: APIClient.BACKEND.STAGING,
    fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
  });
  createdApiClients.push(apiClient);

  apiClient.context = {
    clientType: ClientType.NONE,
    userId: getUUID(),
    clientId: getUUID(),
  };

  const cryptoClient = new CoreCryptoWrapper({} as any, {} as any);

  const storeEngine = await createMemoryEngine('proteus-service-test');

  const proteusService = new ProteusService(
    apiClient,
    cryptoClient,
    {
      nbPrekeys: 0,
    },
    storeEngine,
  );

  return [proteusService, {apiClient, cryptoClient}];
};

export const cleanupProteusServiceMocks = (): void => {
  createdApiClients.forEach(client => {
    client.dispose();
  });
  createdApiClients.length = 0;
};
