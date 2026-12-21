/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import 'core-js/full/reflect';

import 'fake-indexeddb/auto';

import '../../util/test/mock/wireEnvMock';

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import {ClientClassification} from '../../apiClient/client/clientClassification';
import {ClientType} from '../../apiClient/client/clientType';
import type {RegisteredClient} from '../../apiClient/client/registeredClient';
import {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {Maybe} from 'true-myth';
import {ZodError} from 'zod';

import {Runtime} from '../../commons/util/runtime';
import {PrimaryModal} from '../../components/modals/primaryModal';

import {User} from '../entity/user/user';
import {ClientRecord} from '../storage/record/clientRecord';
import {ClientError} from '../../error/clientError';
import {isRetryableClientStartupFailure} from '../../main/loadLocalClient';
import {reportStartupFailure} from '../../main/reportStartupFailure';
import type {Translate} from '../../util/localizerUtil/translationTypes';

import {ClientRepository} from './clientRepository';
import {ClientMapper} from './clientMapper';
import {ClientEntity} from './clientEntity';

import {entities} from '../../../../test/api/payloads';
import {TestFactory} from '../../../../test/helper/testFactory';
import {translateForTest} from '../../util/test/translateForTest';

describe('ClientRepository', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  const originalPrimaryModalShow = PrimaryModal.show;
  const testFactory = new TestFactory();
  const clientId = '5021d77752286cac';
  let userId = entities.user.john_doe.id;

  beforeAll(async () => {
    await testFactory.exposeClientActors();

    const user = new User(entities.user.john_doe.id, '', translateForTest);
    user.email(entities.user.john_doe.email);
    user.isMe = true;
    user.locale = entities.user.john_doe.locale;
    user.name(entities.user.john_doe.name);

    testFactory.client_repository?.init(user);
    userId = testFactory.client_repository.selfUser().id;
  });

  beforeEach(() => {
    return testFactory.storage_repository.clearStores();
  });

  afterEach(() => {
    PrimaryModal.show = originalPrimaryModalShow;
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('constructCookieLabelKey', () => {
    it.each([Maybe.nothing<string>(), Maybe.just('')])('uses the user ID when the login is %s', login => {
      const repository = testFactory.client_repository;
      const expectedKey = repository.constructCookieLabelKey(Maybe.just(userId), ClientType.PERMANENT);

      expect(repository.constructCookieLabelKey(login, ClientType.PERMANENT)).toBe(expectedKey);
    });

    it('keeps email-based cookie labels distinct from the user ID fallback', () => {
      const repository = testFactory.client_repository;
      const emailKey = repository.constructCookieLabelKey(Maybe.just('test@example.com'), ClientType.PERMANENT);

      expect(emailKey).not.toBe(repository.constructCookieLabelKey(Maybe.nothing(), ClientType.PERMANENT));
    });
  });

  describe('getClientsByUserIds', () => {
    it('maps client entities from client payloads by the backend', async () => {
      const client = new ClientEntity(false, null);
      client.id = clientId;

      testFactory.client_repository['clientState'].currentClient = client;

      const clients = [
        {class: ClientClassification.DESKTOP, id: '706f64373b1bcf79'},
        {class: ClientClassification.PHONE, id: '809fd276d6709474'},
        {class: ClientClassification.DESKTOP, id: '8e11e06549c8cf1a'},
        {class: ClientClassification.TABLET, id: 'c411f97b139c818b'},
        {class: ClientClassification.DESKTOP, id: 'cbf3ea49214702d8'},
      ];
      const apiResponse = {
        '': {[entities.user.john_doe.id]: clients},
      };

      vi.spyOn(testFactory.client_repository.clientService, 'getClientsByUserIds').mockImplementation(() => {
        return Promise.resolve(apiResponse);
      });

      const clientEntities = await testFactory.client_repository.getClientsByUserIds(
        [entities.user.john_doe.qualified_id],
        false,
      );
      expect(clientEntities[''][entities.user.john_doe.id].length).toBe(clients.length);
    });
  });

  describe('getValidLocalClient', () => {
    const clientPayloadServer: RegisteredClient = {
      address: '62.96.148.44',
      class: ClientClassification.DESKTOP,
      capabilities: [],
      cookie: 'client-cookie',
      id: clientId,
      label: 'Windows 10',
      location: {
        lat: 52.5233,
        lon: 13.4138,
      },
      mls_public_keys: {},
      model: 'Wire for Windows',
      time: '2016-05-02T11:53:49.976Z',
      type: ClientType.PERMANENT,
    };

    const clientPayloadDatabase: ClientRecord = {
      ...clientPayloadServer,
      meta: {
        is_verified: true,
        is_mls_verified: true,
        primary_key: 'local_identity',
      },
    };

    it('resolves with a valid client', async () => {
      const clientService = testFactory.client_repository.clientService;
      vi.spyOn(clientService, 'loadClientFromDb').mockResolvedValue(clientPayloadDatabase);
      vi.spyOn(clientService, 'getClients').mockResolvedValue([
        {...clientPayloadServer, id: 'other-client'},
        clientPayloadServer,
      ]);

      const client = await testFactory.client_repository.getValidLocalClient();

      expect(client.id).toBe(clientId);
    });

    it('rejects with CLIENT_NOT_SET without asking the backend if no client is found locally', async () => {
      const clientService = testFactory.client_repository.clientService;
      vi.spyOn(clientService, 'loadClientFromDb').mockResolvedValue(ClientRepository.PRIMARY_KEY_CURRENT_CLIENT);
      const getClients = vi.spyOn(clientService, 'getClients');

      await expect(testFactory.client_repository.getValidLocalClient()).rejects.toMatchObject({
        type: ClientError.TYPE.CLIENT_NOT_SET,
      });
      expect(getClients).not.toHaveBeenCalled();
    });

    it('rejects with NO_VALID_CLIENT if the backend client list does not contain the client', async () => {
      const clientService = testFactory.client_repository.clientService;
      vi.spyOn(clientService, 'loadClientFromDb').mockResolvedValue(clientPayloadDatabase);
      vi.spyOn(clientService, 'getClients').mockResolvedValue([{...clientPayloadServer, id: 'other-client'}]);

      await expect(testFactory.client_repository.getValidLocalClient()).rejects.toMatchObject({
        type: ClientError.TYPE.NO_VALID_CLIENT,
      });
    });

    it.each([
      ['a 404 backend error', new BackendError('Not found', BackendErrorLabel.NOT_FOUND, HTTP_STATUS.NOT_FOUND)],
      ['a 500 backend error', new BackendError('Server error', BackendErrorLabel.SERVER_ERROR, 500)],
      ['a network error', new Error('Network Error')],
      ['a malformed client list', new ZodError([])],
    ])('reports %s from the client list request as a retryable request failure', async (_, requestError) => {
      const clientService = testFactory.client_repository.clientService;
      vi.spyOn(clientService, 'loadClientFromDb').mockResolvedValue(clientPayloadDatabase);
      vi.spyOn(clientService, 'getClients').mockRejectedValue(requestError);

      await expect(testFactory.client_repository.getValidLocalClient()).rejects.toMatchObject({
        type: ClientError.TYPE.REQUEST_FAILURE,
        cause: requestError,
      });
    });

    it('hands a failed client list request to the startup failure handler as a retryable failure', async () => {
      const clientService = testFactory.client_repository.clientService;
      vi.spyOn(clientService, 'loadClientFromDb').mockResolvedValue(clientPayloadDatabase);
      vi.spyOn(clientService, 'getClients').mockRejectedValue(new Error('Network Error'));
      const handleBaseError = vi.fn().mockResolvedValue(undefined);

      const startupError = await testFactory.client_repository.getValidLocalClient().catch((error: unknown) => {
        return error;
      });
      await reportStartupFailure(startupError, {handleBaseError, reportStartup: vi.fn().mockResolvedValue(undefined)});

      expect(startupError).toBeInstanceOf(ClientError);
      expect(handleBaseError).toHaveBeenCalledWith(startupError);
      expect(isRetryableClientStartupFailure(startupError as ClientError)).toBe(true);
    });

    it('rejects with DATABASE_FAILURE if the local client cannot be read', async () => {
      vi.spyOn(testFactory.client_repository.clientService, 'loadClientFromDb').mockReturnValue(
        Promise.reject(new Error('Expected unit test error')),
      );

      await expect(testFactory.client_repository.getValidLocalClient()).rejects.toMatchObject({
        type: ClientError.TYPE.DATABASE_FAILURE,
      });
    });
  });

  describe('isCurrentClientPermanent', () => {
    beforeEach(() => {
      vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(false);
      testFactory.client_repository['clientState'].currentClient = undefined;
    });

    it('returns true on Electron', () => {
      const clientPayload: ClientRecord = {
        class: ClientClassification.DESKTOP,
        id: clientId,
        meta: {},
        type: ClientType.PERMANENT,
      };
      const clientEntity = ClientMapper.mapClient(clientPayload, true, '');
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
      const isPermanent = testFactory.client_repository.isCurrentClientPermanent();

      expect(isPermanent).toBeTruthy();
    });

    it('returns true on Electron even if client is temporary', () => {
      const clientPayload: ClientRecord = {
        class: ClientClassification.DESKTOP,
        id: clientId,
        meta: {},
        type: ClientType.TEMPORARY,
      };
      const clientEntity = ClientMapper.mapClient(clientPayload, true, '');
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
      const isPermanent = testFactory.client_repository.isCurrentClientPermanent();

      expect(isPermanent).toBeTruthy();
    });

    it('throws an error on Electron if no current client', () => {
      vi.spyOn(Runtime, 'isDesktopApp').mockReturnValue(true);
      const functionCall = (): boolean => {
        return testFactory.client_repository.isCurrentClientPermanent();
      };

      expect(functionCall).toThrow(ClientError);
    });

    it('returns true if current client is permanent', () => {
      const clientPayload: ClientRecord = {
        class: ClientClassification.PHONE,
        id: clientId,
        meta: {},
        type: ClientType.PERMANENT,
      };
      const clientEntity = ClientMapper.mapClient(clientPayload, true, '');
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      const isPermanent = testFactory.client_repository.isCurrentClientPermanent();

      expect(isPermanent).toBeTruthy();
    });

    it('returns false if current client is temporary', () => {
      const clientPayload: ClientRecord = {
        class: ClientClassification.PHONE,
        id: clientId,
        meta: {},
        type: ClientType.TEMPORARY,
      };
      const clientEntity = ClientMapper.mapClient(clientPayload, true, '');
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      const isPermanent = testFactory.client_repository.isCurrentClientPermanent();

      expect(isPermanent).toBeFalsy();
    });

    it('throws an error if no current client', () => {
      const functionCall = (): boolean => {
        return testFactory.client_repository.isCurrentClientPermanent();
      };

      expect(functionCall).toThrow(ClientError);
    });
  });

  describe('isCurrentClient', () => {
    //@ts-ignore
    beforeEach(() => {
      return (testFactory.client_repository['clientState'].currentClient = undefined);
    });

    it('returns true if user ID and client ID match', () => {
      const clientEntity = new ClientEntity(false, null);
      clientEntity.id = clientId;
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      testFactory.client_repository.selfUser(new User(userId, '', translateForTest));
      const result = testFactory.client_repository['isCurrentClient']({domain: '', id: userId}, clientId);

      expect(result).toBeTruthy();
    });

    it('returns false if only the user ID matches', () => {
      const clientEntity = new ClientEntity(false, null);
      clientEntity.id = clientId;
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      const result = testFactory.client_repository['isCurrentClient']({domain: '', id: userId}, 'ABCDE');

      expect(result).toBeFalsy();
    });

    it('returns false if only the client ID matches', () => {
      const clientEntity = new ClientEntity(false, null);
      clientEntity.id = clientId;
      testFactory.client_repository['clientState'].currentClient = clientEntity;
      const result = testFactory.client_repository['isCurrentClient']({domain: '', id: 'ABCDE'}, clientId);

      expect(result).toBeFalsy();
    });

    it('throws an error if current client is not set', () => {
      const functionCall = (): boolean => {
        return testFactory.client_repository['isCurrentClient']({domain: '', id: userId}, clientId);
      };

      expect(functionCall).toThrow(ClientError);
    });

    it('throws an error if client ID is not specified', () => {
      testFactory.client_repository['clientState'].currentClient = new ClientEntity(false, null);
      const functionCall = (): boolean => {
        return testFactory.client_repository['isCurrentClient'](
          {domain: '', id: userId},
          undefined as unknown as string,
        );
      };

      expect(functionCall).toThrow(ClientError);
    });

    it('throws an error if user ID is not specified', () => {
      testFactory.client_repository['clientState'].currentClient = new ClientEntity(false, null);
      const functionCall = (): boolean => {
        return testFactory.client_repository['isCurrentClient'](undefined as unknown as QualifiedId, clientId);
      };

      expect(functionCall).toThrow(ClientError);
    });
  });

  describe('logoutClient with pending messages', () => {
    const createRepository = (translate: Translate, pendingMessages: number): ClientRepository => {
      return new ClientRepository(
        {} as any,
        {} as any,
        translate,
        () => {
          return pendingMessages;
        },
        {
          currentClient: {
            isTemporary: () => {
              return false;
            },
          },
        } as any,
        {} as any,
      );
    };
    const translate = ((translationKey: Parameters<Translate>[0], substitutions?: Record<string, string | number>) => {
      return `translated:${translationKey}:${substitutions?.count ?? ''}`;
    }) as Translate;

    it.each([
      [1, 'translated:modalAccountLogoutOptionWithPendingMessage:'],
      [3, 'translated:modalAccountLogoutOptionWithPendingMessagesPlural:3'],
    ])('names the %s pending messages in the option label', async (count, expectedOption) => {
      const primaryModalShow = vi.fn();
      PrimaryModal.show = primaryModalShow;
      await createRepository(translate, count).logoutClient();

      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.OPTION,
        expect.objectContaining({text: expect.objectContaining({option: expectedOption})}),
        undefined,
        translate,
      );
      const [, options] = primaryModalShow.mock.calls[0];
      expect(options.text).not.toHaveProperty('message');
    });

    it('keeps the plain option label without pending messages', async () => {
      const primaryModalShow = vi.fn();
      PrimaryModal.show = primaryModalShow;
      await createRepository(translate, 0).logoutClient();

      const [, options] = primaryModalShow.mock.calls[0];
      expect(options.text.option).toBe('translated:modalAccountLogoutOption:');
      expect(options.text).not.toHaveProperty('message');
    });
  });

  describe('logoutClient', () => {
    it('uses the injected translate function for the logout modal copy', async () => {
      const translate = vi.fn((translationKey: Parameters<Translate>[0]) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const primaryModalShow = vi.fn();
      const clientRepository = new ClientRepository(
        {} as any,
        {} as any,
        translate,
        () => {
          return 0;
        },
        {
          currentClient: {
            isTemporary: () => {
              return false;
            },
          },
        } as any,
        {} as any,
      );

      PrimaryModal.show = primaryModalShow;

      await clientRepository.logoutClient();

      expect(translate).toHaveBeenCalledWith('modalAccountLogoutAction');
      expect(translate).toHaveBeenCalledWith('modalAccountLogoutOption');
      expect(translate).toHaveBeenCalledWith('modalAccountLogoutHeadline');
      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.OPTION,
        expect.objectContaining({
          primaryAction: expect.objectContaining({text: 'translated:modalAccountLogoutAction'}),
          text: expect.objectContaining({
            option: 'translated:modalAccountLogoutOption',
            title: 'translated:modalAccountLogoutHeadline',
          }),
        }),
        undefined,
        translate,
      );
    });
  });
});
