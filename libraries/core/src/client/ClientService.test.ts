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

import {ClientClassification, ClientType, RegisteredClient} from '@wireapp/api-client/lib/client/';
import {AxiosError, AxiosResponse} from 'axios';
import {ZodError} from 'zod';

import {APIClient} from '@wireapp/api-client';
import {CRUDEngine} from '@wireapp/store-engine';

import {ClientDatabaseRepository} from './ClientDatabaseRepository';
import {ClientRemovedError} from './ClientRemovedError';
import {ClientService} from './ClientService';

import type {ProteusService} from '../messagingProtocols/proteus';
import {createMemoryEngine} from '../test/StoreHelper';

const localClientId = 'local-client';

const createRegisteredClient = (id: string, type = ClientType.PERMANENT): RegisteredClient => ({
  class: ClientClassification.DESKTOP,
  id,
  type,
  time: '2026-01-01T00:00:00.000Z',
  cookie: 'cookie',
});

const createBackendError = (status: number) =>
  new AxiosError(`Request failed with status ${status}`, String(status), undefined, undefined, {
    status,
  } as AxiosResponse);

describe('ClientService', () => {
  describe('loadClient', () => {
    let storeEngine: CRUDEngine;
    let getClients: jest.Mock;
    let wipe: jest.Mock;
    let clientService: ClientService;

    const storeLocalClient = async (type = ClientType.PERMANENT) => {
      await new ClientDatabaseRepository(storeEngine).createLocalClient(createRegisteredClient(localClientId, type));
    };

    beforeEach(async () => {
      storeEngine = await createMemoryEngine();
      getClients = jest.fn();
      wipe = jest.fn().mockResolvedValue(undefined);
      const apiClient = {api: {client: {getClients}}} as unknown as APIClient;
      const proteusService = {wipe} as unknown as ProteusService;
      clientService = new ClientService(apiClient, proteusService, storeEngine);
    });

    it('returns the refreshed local client if the backend lists it', async () => {
      await storeLocalClient();
      getClients.mockResolvedValue([
        createRegisteredClient('other-client'),
        {...createRegisteredClient(localClientId), label: 'from backend'},
      ]);

      const client = await clientService.loadClient();

      expect(client?.id).toBe(localClientId);
      expect(client?.label).toBe('from backend');
      expect(wipe).not.toHaveBeenCalled();
    });

    it('wipes the identity and throws ClientRemovedError if the backend list does not contain the local client', async () => {
      await storeLocalClient();
      const clearTables = jest.spyOn(storeEngine, 'clearTables');
      getClients.mockResolvedValue([createRegisteredClient('other-client')]);

      await expect(clientService.loadClient()).rejects.toBeInstanceOf(ClientRemovedError);
      expect(wipe).toHaveBeenCalledTimes(1);
      expect(clearTables).not.toHaveBeenCalled();
    });

    it('also clears the database of a removed temporary client', async () => {
      await storeLocalClient(ClientType.TEMPORARY);
      const clearTables = jest.spyOn(storeEngine, 'clearTables');
      getClients.mockResolvedValue([]);

      await expect(clientService.loadClient()).rejects.toBeInstanceOf(ClientRemovedError);
      expect(wipe).toHaveBeenCalledTimes(1);
      expect(clearTables).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a 404', createBackendError(404)],
      ['a 500', createBackendError(500)],
      ['a network error', new AxiosError('Network Error', AxiosError.ERR_NETWORK)],
    ])('rethrows %s from the backend without wiping', async (_, backendError) => {
      await storeLocalClient();
      const clearTables = jest.spyOn(storeEngine, 'clearTables');
      getClients.mockRejectedValue(backendError);

      await expect(clientService.loadClient()).rejects.toBe(backendError);
      expect(wipe).not.toHaveBeenCalled();
      expect(clearTables).not.toHaveBeenCalled();
    });

    it('rethrows a malformed client list without wiping', async () => {
      await storeLocalClient();
      const malformedListError = new ZodError([]);
      getClients.mockRejectedValue(malformedListError);

      await expect(clientService.loadClient()).rejects.toBe(malformedListError);
      expect(wipe).not.toHaveBeenCalled();
    });

    it('rethrows a local read error without asking the backend or wiping', async () => {
      const readError = new Error('disk full');
      jest.spyOn(storeEngine, 'read').mockRejectedValue(readError);

      await expect(clientService.loadClient()).rejects.toBe(readError);
      expect(getClients).not.toHaveBeenCalled();
      expect(wipe).not.toHaveBeenCalled();
    });

    it.each([
      ['an empty id', {id: '', type: ClientType.PERMANENT}],
      ['a whitespace id', {id: '   ', type: ClientType.PERMANENT}],
      ['no id', {type: ClientType.PERMANENT}],
    ])('returns no client without asking the backend or wiping if the local record has %s', async (_, storedClient) => {
      await storeEngine.create(
        ClientDatabaseRepository.STORES.CLIENTS,
        ClientDatabaseRepository.KEYS.LOCAL_IDENTITY,
        storedClient,
      );
      const clearTables = jest.spyOn(storeEngine, 'clearTables');
      getClients.mockResolvedValue([createRegisteredClient('abc123')]);

      await expect(clientService.loadClient()).resolves.toBeUndefined();
      expect(getClients).not.toHaveBeenCalled();
      expect(wipe).not.toHaveBeenCalled();
      expect(clearTables).not.toHaveBeenCalled();
    });

    it('returns no client if there is no local record', async () => {
      await expect(clientService.loadClient()).resolves.toBeUndefined();
      expect(getClients).not.toHaveBeenCalled();
      expect(wipe).not.toHaveBeenCalled();
    });
  });
});
