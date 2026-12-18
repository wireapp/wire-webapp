/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../util/test/mock/wireEnvMock';

import {afterAll, afterEach, describe, expect, it, vi} from 'vitest';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {APIClient} from '../../service/apiClientSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {amplify} from 'amplify';
import {StatusCodes} from 'http-status-codes';

import {WebAppEvents} from '../../webAppEvents';

import {PrimaryModal} from '../../components/modals/primaryModal';
import {Conversation} from '../entity/conversation';
import {SelfService} from '../self/selfService';
import {TeamService} from '../team/teamService';
import {UserRepository} from '../user/userRepository';
import {generateUser} from '../../../../test/helper/userGenerator';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../util/test/translateForTest';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {createUuid} from '../../util/uuid';

import {ConnectionEntity} from './connectionEntity';
import {ConnectionRepository} from './connectionRepository';
import type {User} from '../entity/user/user';
import {ConnectionService} from './connectionService';
import {ConnectionState} from './connectionState';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';

const apiClientForTest = new APIClient({fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest()});

function buildConnectionRepository(translate: Translate): readonly [
  ConnectionRepository,
  {
    readonly connectionState: ConnectionState;
    readonly userRepository: UserRepository;
    readonly connectionService: ConnectionService;
  },
] {
  const connectionState = new ConnectionState();
  const connectionService = new ConnectionService(apiClientForTest);
  const selfService = new SelfService(apiClientForTest, createCoreTestFixture({}));
  const teamService = new TeamService(apiClientForTest);
  const userRepository = {refreshUser: vi.fn()} as unknown as UserRepository;
  return [
    new ConnectionRepository(connectionService, userRepository, selfService, teamService, translate, connectionState),
    {connectionState, userRepository, connectionService},
  ] as const;
}

function createConnection(): User {
  const user = generateUser(undefined, {assets: []});
  const connection = new ConnectionEntity();
  connection.userId = user.qualifiedId;
  connection.conversationId = {id: createUuid(), domain: user.domain};
  user.connection(connection);
  return user;
}

describe('ConnectionRepository', () => {
  const originalPrimaryModalShow = PrimaryModal.show;

  afterAll(() => {
    apiClientForTest.dispose();
  });

  afterEach(() => {
    PrimaryModal.show = originalPrimaryModalShow;
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('cancelRequest', () => {
    const [connectionRepository, {connectionService, userRepository}] = buildConnectionRepository(translateForTest);

    it('sets the connection status to cancelled', () => {
      const user = createConnection();
      connectionRepository.addConnectionEntity(requireValueForTest(user.connection()));
      vi.spyOn(connectionService, 'putConnections').mockResolvedValue({} as any);
      return connectionRepository.cancelRequest(user).then(() => {
        expect(connectionService.putConnections).toHaveBeenCalled();
      });
    });

    it('switches the conversation if requested', async () => {
      const user = createConnection();
      connectionRepository.addConnectionEntity(requireValueForTest(user.connection()));
      vi.spyOn(connectionService, 'putConnections').mockResolvedValue({} as any);
      const amplifySpy = vi.fn();
      amplify.subscribe(WebAppEvents.CONVERSATION.SHOW, amplifySpy);

      try {
        await connectionRepository.cancelRequest(
          user,
          true,
          new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
        );

        expect(connectionService.putConnections).toHaveBeenCalled();
        expect(amplifySpy).toHaveBeenCalled();
      } finally {
        amplify.unsubscribe(WebAppEvents.CONVERSATION.SHOW, amplifySpy);
      }
    });

    it('deletes connection request if the other user does not exist on backend anymore', async () => {
      const user = createConnection();

      connectionRepository.addConnectionEntity(requireValueForTest(user.connection()));

      vi.spyOn(userRepository, 'refreshUser').mockImplementationOnce(async () => {
        user.isDeleted = true;
        return user;
      });
      vi.spyOn(connectionService, 'putConnections').mockRejectedValueOnce(
        new BackendError('', BackendErrorLabel.NOT_CONNECTED, StatusCodes.FORBIDDEN),
      );
      await connectionRepository.cancelRequest(user);

      expect(connectionService.putConnections).toHaveBeenCalled();
      expect(connectionRepository['connectionState'].connections()).not.toContain(user.connection());
      expect(user.connection()).toEqual(null);
    });
  });

  describe('getConnectionByConversationId', () => {
    const [connectionRepository] = buildConnectionRepository(translateForTest);

    it('should return the expected connection for the given conversation id', () => {
      const userA = createConnection();
      connectionRepository.addConnectionEntity(requireValueForTest(userA.connection()));
      const connectionEntity = connectionRepository.getConnectionByConversationId(
        requireValueForTest(userA.connection()).conversationId,
      );

      expect(connectionEntity).toBe(userA.connection());

      const otherConnectionEntity = connectionRepository.getConnectionByConversationId({domain: '', id: 'random'});

      expect(otherConnectionEntity).not.toBeDefined();
    });
  });

  describe('getConnections', () => {
    const [connectionRepository, {connectionService}] = buildConnectionRepository(translateForTest);
    it('de-duplicates connection requests', async () => {
      const connectionRequest = {
        conversation: '45c8f986-6c8f-465b-9ac9-bd5405e8c944',
        from: 'd5a39ffb-6ce3-4cc8-9048-0e15d031b4c5',
        last_update: '2015-01-07T16:08:36.537Z',
        message: `Hi Jane Doe,\nLet's connect.\nJohn Doe`,
        status: ConnectionStatus.ACCEPTED,
        to: '7025598b-ffac-4993-8a81-af3f35b7147f',
      };

      vi.spyOn(connectionService, 'getConnections').mockResolvedValue([connectionRequest, connectionRequest]);

      await connectionRepository.getConnections([]);

      const storedConnection = connectionRepository.getConnectionByConversationId({
        id: connectionRequest.conversation,
        domain: '',
      });

      expect(storedConnection?.from).toEqual(connectionRequest.from);
    });
  });

  describe('createConnection', () => {
    it('uses the injected translate function for modal copy', async () => {
      const translate = vi.fn((translationKey: Parameters<Translate>[0]) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const [connectionRepository, {connectionService}] = buildConnectionRepository(translate);
      const user = generateUser(undefined, {assets: []});
      const primaryModalShow = vi.fn();

      connectionService.postConnections = vi
        .fn()
        .mockRejectedValueOnce(
          new BackendError('', BackendErrorLabel.FEDERATION_NOT_ALLOWED, StatusCodes.FORBIDDEN),
        ) as any;
      PrimaryModal.show = primaryModalShow;

      await connectionRepository.createConnection(user);

      expect(translate).toHaveBeenCalledWith('modalUserCannotConnectHeadline');
      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.ACKNOWLEDGE,
        expect.objectContaining({
          text: expect.objectContaining({
            translatedMessage: expect.objectContaining({
              translationKey: 'modalUserCannotSendConnectionNotFederatingMessage',
              values: [expect.objectContaining({placeholder: 'username', runtimeText: user.name()})],
            }),
            title: 'translated:modalUserCannotConnectHeadline',
          }),
        }),
        undefined,
        translate,
      );
    });
  });
});
