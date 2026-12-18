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

import {ClientType} from '@wireapp/api-client/lib/client/';
import {isTeamMembersFetchRequested} from '@wireapp/core/lib/util/teamMembersFetchRequest';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';

import {mockStoreFactory} from '../../util/test/mockStoreFactory';
import {ClientActionCreator} from '../action/creator/';

import {actionRoot} from '.';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

class FullStorage extends MemoryStorage {
  override setItem(): void {
    throw new Error('QuotaExceededError');
  }
}

const localClient = {id: 'client-id'};

function createStoreWithLocalClient(localStorage: Storage) {
  return mockStoreFactory({
    actions: actionRoot,
    localStorage,
    core: {
      getLocalClient: jest.fn().mockResolvedValue(localClient),
      service: {team: {getCommonFeatureConfig: jest.fn().mockResolvedValue({})}},
      initClient: jest.fn().mockResolvedValue(localClient),
    } as any,
  })({});
}

describe('ClientAction', () => {
  it('requests fetching the team members once the client is initialized', async () => {
    const localStorage = new MemoryStorage();
    const store = createStoreWithLocalClient(localStorage);

    await store.dispatch(actionRoot.clientAction.doInitializeClient(ClientType.PERMANENT));

    expect(isTeamMembersFetchRequested(localStorage)).toBe(true);
  });

  it('still initializes the client when the team members fetch cannot be requested', async () => {
    const store = createStoreWithLocalClient(new FullStorage());

    await store.dispatch(actionRoot.clientAction.doInitializeClient(ClientType.PERMANENT));

    expect(store.getActions()).toEqual([
      ClientActionCreator.successfulInitializeClient({isNew: false, client: localClient as any}),
    ]);
  });

  it('fetches all self clients', async () => {
    const mockedActions = {};
    const mockedApiClient = {
      api: {
        client: {getClients: () => Promise.resolve([])},
      },
    };
    const mockedCore = {};

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient,
      core: mockedCore,
    })({});
    await store.dispatch(actionRoot.clientAction.doGetAllClients());

    expect(store.getActions()).toEqual([
      ClientActionCreator.startGetAllClients(),
      ClientActionCreator.successfulGetAllClients([]),
    ]);
  });

  it('handles failed fetch of all self clients', async () => {
    const backendError = new Error() as any;
    backendError.code = HTTP_STATUS.FORBIDDEN;
    backendError.label = 'invalid-credentials';
    backendError.message = 'Authentication failed.';
    const mockedActions = {};
    const mockedApiClient = {
      api: {client: {getClients: () => Promise.reject(backendError)}},
    };
    const mockedCore = {};

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient,
      core: mockedCore,
    })({});
    await expect(store.dispatch(actionRoot.clientAction.doGetAllClients())).rejects.toMatchObject({
      code: backendError.code,
      label: backendError.label,
      message: backendError.message,
    });
    expect(store.getActions()).toEqual([
      ClientActionCreator.startGetAllClients(),
      ClientActionCreator.failedGetAllClients(backendError),
    ]);
  });

  it('removes a self client', async () => {
    const clientId = 'clientId';
    const password = 'password';
    const mockedActions = {};
    const mockedApiClient = {
      api: {client: {deleteClient: () => Promise.resolve()}},
    };
    const mockedCore = {};

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient,
      core: mockedCore,
    })({});
    await store.dispatch(actionRoot.clientAction.doRemoveClient(clientId, password));

    expect(store.getActions()).toEqual([
      ClientActionCreator.startRemoveClient(),
      ClientActionCreator.successfulRemoveClient(clientId),
    ]);
  });

  it('handles failed self client removal', async () => {
    const clientId = 'clientId';
    const password = 'password';
    const backendError = new Error() as any;
    backendError.code = HTTP_STATUS.FORBIDDEN;
    backendError.label = 'invalid-credentials';
    backendError.message = 'Authentication failed.';
    const mockedActions = {};
    const mockedApiClient = {
      api: {client: {deleteClient: () => Promise.reject(backendError)}},
    };
    const mockedCore = {};

    const store = mockStoreFactory({
      actions: mockedActions,
      apiClient: mockedApiClient,
      core: mockedCore,
    })({});
    await expect(store.dispatch(actionRoot.clientAction.doRemoveClient(clientId, password))).rejects.toMatchObject({
      code: backendError.code,
      label: backendError.label,
      message: backendError.message,
    });
    expect(store.getActions()).toEqual([
      ClientActionCreator.startRemoveClient(),
      ClientActionCreator.failedRemoveClient(backendError),
    ]);
  });
});
