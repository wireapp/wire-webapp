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

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {arrayIncludes} from 'ts-extras';

import {nodePlatform} from '../../../../../apiClient/shims/node/platform';

import type {QualifiedUserClients} from '../../../../../apiClient/conversation/qualifiedUserClients';
import type {UserClients} from '../../../../../apiClient/conversation/userClients';
import {QualifiedId} from '../../../../../apiClient/user/qualifiedId';
import {QualifiedUserPreKeyBundleMap} from '../../../../../apiClient/user/userPreKeyBundleMap';

import {APIClient} from '../../../../../apiClient/apiClient';

import {constructSessionId, initSession, initSessions} from './sessionHandler';

import type {CryptoClient} from '../../proteusService/cryptoClient/cryptoClient.types';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../../../commons/util/testUtils';

function generatePrekeys(recipients: QualifiedUserClients): Promise<{
  qualified_user_client_prekeys: QualifiedUserPreKeyBundleMap;
  failed_to_list: QualifiedId[];
}> {
  const prekeys: QualifiedUserPreKeyBundleMap = {};
  const failed: QualifiedId[] = [];

  Object.entries(recipients).forEach(recipientDomainEntry => {
    const [domain, userClients] = recipientDomainEntry;
    Object.entries(userClients).forEach(recipientUserEntry => {
      const [userId, clientIds] = recipientUserEntry;
      if (domain.startsWith('offline:')) {
        failed.push({id: userId, domain});
        return;
      }
      const domainUsers = prekeys[domain] || {};
      domainUsers[userId] = clientIds.reduce((acc, clientId, index) => {
        const payload = clientId.startsWith('deleted:')
          ? null
          : {
              id: index,
              key: 'pQABARn//wKhAFggJ1Fbpg5l6wnzKOJE+vXpRnkqUYhIvVnR5lNXEbO2o/0DoQChAFggHxZvgvtDktY/vqBcpjjo6rQnXvcNQhfwmy8AJQJKlD0E9g==',
            };
        return {
          ...acc,
          [clientId]: payload,
        };
      }, {});
      prekeys[domain] = domainUsers;
    });
  });

  return Promise.resolve({qualified_user_client_prekeys: prekeys, failed_to_list: failed});
}

describe('SessionHandler', () => {
  function createCryptoClientForTest(): CryptoClient {
    return {
      sessionFromMessage: vi.fn(),
      sessionFromPrekey: vi.fn(),
      sessionExists: vi.fn(),
      saveSession: vi.fn(),
      deleteSession: vi.fn(),
    } as unknown as CryptoClient;
  }

  let cryptoClient: CryptoClient;
  let apiClient: APIClient;

  beforeEach(() => {
    cryptoClient = createCryptoClientForTest();
    apiClient = new APIClient({
      platform: nodePlatform,
      urls: APIClient.BACKEND.STAGING,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
    });
    vi.spyOn(apiClient.api.user, 'postMultiPreKeyBundles').mockImplementation(generatePrekeys);
  });

  afterEach(() => {
    apiClient.dispose();
  });

  describe('constructSessionId', () => {
    describe('constructs a session ID', () => {
      it('without a domain', () => {
        const sessionId = constructSessionId({userId: {id: 'user-id', domain: ''}, clientId: 'client-id'});
        expect(sessionId).toBe('user-id@client-id');
      });

      it('with a domain', () => {
        const sessionId = constructSessionId({
          userId: {id: 'user-id', domain: 'domain'},
          clientId: 'client-id',
        });
        expect(sessionId).toBe('domain@user-id@client-id');
      });

      it('with a qualified ID', () => {
        const sessionId = constructSessionId({
          userId: {id: 'user-id', domain: 'domain'},
          clientId: 'client-id',
        });
        expect(sessionId).toBe('domain@user-id@client-id');
      });
    });
  });

  describe('initSession', () => {
    it('only returns sessions that already exists', async () => {
      vi.spyOn(cryptoClient, 'sessionExists').mockResolvedValue(true);

      await initSession({userId: {id: 'user1', domain: 'domain'}, clientId: 'client1'}, {apiClient, cryptoClient});

      expect(cryptoClient.sessionFromPrekey).not.toHaveBeenCalled();
    });

    it('creates the session if it does not already exist', async () => {
      const userId = {id: 'user1', domain: 'domain'};
      const clientId = 'client1';
      vi.spyOn(cryptoClient, 'sessionExists').mockResolvedValue(false);

      const sessionId = constructSessionId({
        userId,
        clientId,
      });
      await initSession({userId, clientId}, {apiClient, cryptoClient});

      expect(cryptoClient.sessionFromPrekey).toHaveBeenCalledWith(sessionId, expect.any(Object));
    });
  });

  describe('initSessions', () => {
    it('creates new sessions only for sessions that are missing', async () => {
      const existingUserClients: UserClients = {
        'existing-user1': ['client1'],
        'existing-user2': ['client1', 'client2'],
      };

      const missingUserClients: UserClients = {
        'missing-user1': ['client1'],
        'missing-user2': ['client1', 'client2'],
      };

      const existingSessionIds = [
        'domain@existing-user1@client1',
        'domain@existing-user2@client1',
        'domain@existing-user2@client2',
      ];
      const expectedMissingSessionIds = [
        'domain@missing-user1@client1',
        'domain@missing-user2@client1',
        'domain@missing-user2@client2',
      ];
      const expectedSessionIds = [...existingSessionIds, ...expectedMissingSessionIds].toSorted();
      vi.spyOn(cryptoClient, 'sessionExists').mockImplementation(sessionId => {
        return Promise.resolve(arrayIncludes(existingSessionIds, sessionId));
      });

      const sessionFromPrekeySpy = vi.spyOn(cryptoClient, 'sessionFromPrekey');
      const {sessions} = await initSessions({
        recipients: {domain: {...existingUserClients, ...missingUserClients}},
        apiClient,
        cryptoClient,
      });

      const actualCreatedSessionIds = sessionFromPrekeySpy.mock.calls.map(sessionFromPrekeyCall => {
        const [sessionId] = sessionFromPrekeyCall;

        return sessionId;
      });
      const actualReturnedSessionIds = sessions.toSorted();

      expect(actualCreatedSessionIds.toSorted()).toEqual(expectedMissingSessionIds.toSorted());
      expect(actualReturnedSessionIds).toEqual(expectedSessionIds);
    });

    it('returns the list of deleted clients (clients with null prekeys)', async () => {
      const userClients: UserClients = {
        'existing-user1': ['client1', 'deleted:client2'],
      };
      vi.spyOn(cryptoClient, 'sessionExists').mockResolvedValue(false);

      const {sessions, unknowns} = await initSessions({
        recipients: {domain: userClients},
        apiClient,
        cryptoClient,
      });

      expect(sessions).toEqual(['domain@existing-user1@client1']);
      expect(unknowns).toEqual({domain: {'existing-user1': ['deleted:client2']}});
    });

    it('initializes sessions across multiple domains', async () => {
      const userClients: QualifiedUserClients = {
        domain1: {'existing-user1': ['client11']},
        domain2: {'existing-user2': ['client21']},
      };

      vi.spyOn(cryptoClient, 'sessionExists').mockResolvedValue(true);

      const {sessions, unknowns} = await initSessions({
        recipients: userClients,
        apiClient,
        cryptoClient,
      });

      expect(sessions).toEqual(['domain1@existing-user1@client11', 'domain2@existing-user2@client21']);
      expect(unknowns).toBeUndefined();
    });

    it('returns failed session creation', async () => {
      const recipients: QualifiedUserClients = {
        domain1: {'existing-user1': ['client1']},
        'offline:domain': {user2: ['client12']},
      };
      vi.spyOn(cryptoClient, 'sessionExists').mockResolvedValue(false);

      const {sessions, failed} = await initSessions({
        recipients,
        apiClient,
        cryptoClient,
      });

      expect(sessions).toEqual(['domain1@existing-user1@client1']);
      expect(failed).toEqual([{id: 'user2', domain: 'offline:domain'}]);
    });
  });
});
