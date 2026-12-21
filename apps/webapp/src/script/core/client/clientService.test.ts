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

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {afterEach, describe, expect, it, type Mock, vi} from 'vitest';
import {AxiosError, AxiosResponse} from 'axios';
import {deleteDB, openDB} from 'idb';
import {Maybe, result} from 'true-myth';
import {ZodError} from 'zod';

import type {APIClient} from '../../apiClient/apiClient';
import {ClientType} from '../../apiClient/client/clientType';
import type {RegisteredClient} from '../../apiClient/client/registeredClient';
import {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import type {ProteusService} from '../messagingProtocols/proteus/proteusService/proteusService';
import {getCoreCryptoDbName} from '../messagingProtocols/proteus/proteusService/cryptoClient/coreCryptoWrapper/coreCryptoWrapper';
import {LowDiskSpaceError} from '../storage/engine/error/lowDiskSpaceError';
import {RecordNotFoundError} from '../storage/engine/error/recordNotFoundError';
import {MemoryEngine} from '../storage/engine/memoryEngine';

import {ClientDatabaseRepository} from './clientDatabaseRepository';
import {ClientRemovedError} from './clientRemovedError';
import {ClientService} from './clientService';

function createAxiosError(status?: number): AxiosError {
  const response = status === undefined ? undefined : ({status} as AxiosResponse);

  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, response);
}

type Setup = {
  clientService: ClientService;
  getClients: Mock<APIClient['api']['client']['getClients']>;
  localClient: RegisteredClient;
  proteusService: {wipe: Mock<ProteusService['wipe']>};
  storeEngine: MemoryEngine;
};

type SetupOptions = {
  readonly clientType?: ClientType;
  readonly storeLocalClient?: boolean;
};

const testDatabaseNames = new Set<string>();

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const {clientType = ClientType.PERMANENT, storeLocalClient = true} = options;
  const storeEngine = new MemoryEngine();
  await storeEngine.init('ClientService.test');
  const databaseName = getCoreCryptoDbName(storeEngine);
  testDatabaseNames.add(databaseName);
  const coreCryptoDatabase = await openDB(databaseName);
  coreCryptoDatabase.close();

  const localClient = {id: 'local-client', type: clientType} as RegisteredClient;
  if (storeLocalClient) {
    await new ClientDatabaseRepository(storeEngine).createLocalClient(localClient);
  }

  const getClients = vi.fn<APIClient['api']['client']['getClients']>();
  const proteusService = {wipe: vi.fn<ProteusService['wipe']>().mockResolvedValue(undefined)};
  const apiClient = {api: {client: {getClients}}} as unknown as APIClient;
  const clientService = new ClientService(
    apiClient,
    proteusService as unknown as ProteusService,
    storeEngine,
    createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
  );

  return {clientService, getClients, localClient, proteusService, storeEngine};
}

describe('ClientService.loadClient', () => {
  afterEach(async () => {
    await Promise.all(
      Array.from(testDatabaseNames, databaseName => {
        return deleteDB(databaseName);
      }),
    );
    testDatabaseNames.clear();
  });

  it('returns Nothing without asking the backend when there is no local client', async () => {
    const {clientService, getClients} = await setup({storeLocalClient: false});

    await expect(clientService.loadClient()).resolves.toEqual(result.ok(Maybe.nothing()));
    expect(getClients).not.toHaveBeenCalled();
  });

  it.each([
    {description: 'an empty id', storedClient: {id: '', type: ClientType.PERMANENT}},
    {description: 'a whitespace id', storedClient: {id: '   ', type: ClientType.PERMANENT}},
    {description: 'no id', storedClient: {type: ClientType.PERMANENT}},
  ])(
    'returns Nothing without asking the backend or wiping anything when the local client has $description',
    async ({storedClient}) => {
      const {clientService, getClients, proteusService, storeEngine} = await setup({storeLocalClient: false});
      await storeEngine.create(
        ClientDatabaseRepository.STORES.CLIENTS,
        ClientDatabaseRepository.KEYS.LOCAL_IDENTITY,
        storedClient,
      );
      getClients.mockResolvedValue([{id: 'abc123', type: ClientType.PERMANENT} as RegisteredClient]);
      const clearTables = vi.spyOn(storeEngine, 'clearTables');

      const loadResult = await clientService.loadClient();

      expect(getClients).not.toHaveBeenCalled();
      expect(proteusService.wipe).not.toHaveBeenCalled();
      expect(clearTables).not.toHaveBeenCalled();
      await expect(indexedDB.databases()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
      );
      expect(loadResult).toEqual(result.ok(Maybe.nothing()));
    },
  );

  it('returns the local client updated with the backend data', async () => {
    const {clientService, getClients, localClient} = await setup();
    getClients.mockResolvedValue([{id: 'other-client'} as RegisteredClient, {...localClient, label: 'updated'}]);

    await expect(clientService.loadClient()).resolves.toEqual(
      result.ok(Maybe.just(expect.objectContaining({id: localClient.id, label: 'updated'}))),
    );
  });

  it('returns Err when the local client cannot be read', async () => {
    const {clientService, getClients, proteusService, storeEngine} = await setup();
    const databaseError = new Error('Internal error opening backing store for indexedDB.open.');
    vi.spyOn(storeEngine, 'read').mockRejectedValue(databaseError);

    await expect(clientService.loadClient()).resolves.toEqual(result.err(databaseError));
    expect(getClients).not.toHaveBeenCalled();
    expect(proteusService.wipe).not.toHaveBeenCalled();
    await expect(indexedDB.databases()).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
    );
  });

  it('captures a synchronous storage failure in the Task', async () => {
    const {clientService, getClients, proteusService, storeEngine} = await setup();
    const databaseError = new Error('IndexedDB is unavailable');
    vi.spyOn(storeEngine, 'read').mockImplementation(() => {
      throw databaseError;
    });

    const loadResult = await clientService.loadClient();

    expect(loadResult.isErr).toBe(true);
    if (loadResult.isErr) {
      expect(loadResult.error).toBe(databaseError);
    }
    expect(getClients).not.toHaveBeenCalled();
    expect(proteusService.wipe).not.toHaveBeenCalled();
  });

  it('normalizes an unknown request rejection without losing its cause', async () => {
    const {clientService, getClients, proteusService} = await setup();
    const requestFailure = {message: 'Connection interrupted'};
    getClients.mockRejectedValue(requestFailure);

    const loadResult = await clientService.loadClient();

    expect(loadResult.isErr).toBe(true);
    if (loadResult.isErr) {
      expect(loadResult.error).toBeInstanceOf(Error);
      expect(loadResult.error.cause).toBe(requestFailure);
    }
    expect(proteusService.wipe).not.toHaveBeenCalled();
  });

  it.each([
    new LowDiskSpaceError('Out of disk space'),
    new RecordNotFoundError('Local client disappeared during update'),
    new BackendError('Storage failure with an HTTP-like code', BackendErrorLabel.NOT_FOUND, 404),
  ])('propagates an update failure without treating it as backend removal: %s', async updateError => {
    const {clientService, getClients, localClient, proteusService, storeEngine} = await setup();
    getClients.mockResolvedValue([localClient]);
    vi.spyOn(storeEngine, 'update').mockRejectedValue(updateError);

    await expect(clientService.loadClient()).resolves.toEqual(result.err(updateError));
    expect(proteusService.wipe).not.toHaveBeenCalled();
    await expect(indexedDB.databases()).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
    );
  });

  it.each([
    ['a 404 backend error', new BackendError('Not found', BackendErrorLabel.NOT_FOUND, 404)],
    ['a 404 HTTP error without body', createAxiosError(404)],
    ['a backend error', new BackendError('Server error', BackendErrorLabel.SERVER_ERROR, 500)],
    ['a network error', createAxiosError()],
    ['an HTTP error without body', createAxiosError(503)],
  ])('returns Err and keeps local data when the client list request fails with %s', async (_, backendError) => {
    const {clientService, getClients, proteusService, storeEngine} = await setup();
    getClients.mockRejectedValue(backendError);
    const clearTables = vi.spyOn(storeEngine, 'clearTables');

    await expect(clientService.loadClient()).resolves.toEqual(result.err(backendError));
    expect(proteusService.wipe).not.toHaveBeenCalled();
    expect(clearTables).not.toHaveBeenCalled();
    await expect(indexedDB.databases()).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
    );
  });

  it('returns Err and keeps local data when the client list response is malformed', async () => {
    const {clientService, getClients, proteusService, storeEngine} = await setup();
    getClients.mockRejectedValue(new ZodError([]));
    const clearTables = vi.spyOn(storeEngine, 'clearTables');

    const loadResult = await clientService.loadClient();

    expect(loadResult.isErr).toBe(true);
    expect(proteusService.wipe).not.toHaveBeenCalled();
    expect(clearTables).not.toHaveBeenCalled();
    await expect(indexedDB.databases()).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
    );
  });

  it('returns ClientRemovedError and wipes the identity when the client list does not contain the local client', async () => {
    const {clientService, getClients, localClient, proteusService, storeEngine} = await setup();
    getClients.mockResolvedValue([{id: 'other-client'} as RegisteredClient]);
    const clearTables = vi.spyOn(storeEngine, 'clearTables');

    await expect(clientService.loadClient()).resolves.toEqual(result.err(new ClientRemovedError(localClient.id)));
    expect(proteusService.wipe).toHaveBeenCalled();
    expect(clearTables).not.toHaveBeenCalled();
    await expect(indexedDB.databases()).resolves.not.toEqual(
      expect.arrayContaining([expect.objectContaining({name: getCoreCryptoDbName(storeEngine)})]),
    );
  });

  it('clears all tables when a temporary client is missing from the client list', async () => {
    const {clientService, getClients, storeEngine} = await setup({clientType: ClientType.TEMPORARY});
    getClients.mockResolvedValue([]);
    const clearTables = vi.spyOn(storeEngine, 'clearTables');

    const loadResult = await clientService.loadClient();

    expect(loadResult.isErr && loadResult.error instanceof ClientRemovedError).toBe(true);
    expect(clearTables).toHaveBeenCalled();
  });

  it('returns Err if identity cleanup fails after a confirmed removal', async () => {
    const {clientService, getClients, proteusService, storeEngine} = await setup({clientType: ClientType.TEMPORARY});
    getClients.mockResolvedValue([]);
    const cleanupError = new Error('Identity storage unavailable');
    proteusService.wipe.mockRejectedValue(cleanupError);
    const clearTables = vi.spyOn(storeEngine, 'clearTables');

    await expect(clientService.loadClient()).resolves.toEqual(result.err(cleanupError));
    expect(clearTables).not.toHaveBeenCalled();
  });
});
