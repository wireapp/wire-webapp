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

import '../../util/test/mock/wireEnvMock';
import 'fake-indexeddb/auto';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactActTestSetup';
import '../../../../test/vitest/reactCleanupTestSetup';

import {afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, type MockInstance, vi} from 'vitest';

import {initializeConversationWelcomeCryptoTypesForTest} from '../../../../test/runnerFixtures/conversationRepositoryMlsWelcome.mocks';

import {waitFor} from '@testing-library/react';
import {amplify} from 'amplify';
import {container} from 'tsyringe';
import {task} from 'true-myth';

import {ConversationId, CoreCrypto, CredentialType, DecryptedMessage, DeviceStatus} from '@wireapp/core-crypto';
import {GenericMessage} from '@wireapp/protocol-messaging';

import {generateAPIConversation} from '../../../../test/helper/conversationGenerator';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateUser} from '../../../../test/helper/userGenerator';
import {ClientType} from '../../apiClient/client/clientType';
import {BackendEvent} from '../../apiClient/event/backendEvent';
import {CONVERSATION_EVENT, ConversationCreateEvent} from '../../apiClient/event/conversationEvent';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import {ConversationService as CoreConversationService} from '../../core/conversation/conversationService/conversationService';
import {SubconversationService} from '../../core/conversation/subconversationService/subconversationService';
import {MLSService} from '../../core/messagingProtocols/mls/mlsService/mlsService';
import {createMLSClientId} from '../../core/messagingProtocols/mls/utils/mlsId';
import {ProteusService} from '../../core/messagingProtocols/proteus/proteusService/proteusService';
import {NotificationService} from '../../core/notification/notificationService';
import {NotificationSource} from '../../core/notification/notificationSource.types';
import {CoreDatabase, openDB} from '../../core/storage/coreDb';
import {MemoryEngine} from '../../core/storage/engine/memoryEngine';
import {RecurringTaskScheduler} from '../../core/util/recurringTaskScheduler/recurringTaskScheduler';
import {initMLSGroupConversations} from '../../mls/mlsConversations';
import {APIClient} from '../../service/apiClientSingleton';
import {Core} from '../../service/coreSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {WebAppEvents} from '../../webAppEvents';

import {ConversationRepository} from './conversationRepository';
import {EventBuilder} from './eventBuilder/eventBuilder';

describe('MLS group creation and welcome ordering', () => {
  const conversationId = {id: 'c246a4bf-dd23-4e27-970f-a20a7c0986af', domain: 'wire.com'};
  const groupId = 'Z3JvdXA=';
  const sender = {id: 'aa5b6728-64e0-44b7-ad74-ebcef04ab32e', domain: 'wire.com'};
  let factory: TestFactory;
  let repository: ConversationRepository;
  let database: CoreDatabase;
  let core: Core;
  let mls: MLSService;
  let notifications: NotificationService;
  let conversationService: CoreConversationService;
  let established: boolean;
  let finishWelcome: () => void;
  let createEvent: ConversationCreateEvent;
  let groupCreation: MockInstance;
  let notificationError: Mock;

  beforeAll(initializeConversationWelcomeCryptoTypesForTest);

  beforeEach(async () => {
    established = false;
    core = createCoreTestFixture({backendFeatures: {isFederated: false}, service: {}});
    factory = new TestFactory(core);
    repository = await factory.exposeConversationActors();
    const apiClient = container.resolve(APIClient);
    apiClient.context = {clientId: '0000000000000001', userId: 'self-id', clientType: ClientType.PERMANENT};
    database = await openDB('mls-welcome-order-test');
    mls = new MLSService(
      apiClient,
      {} as CoreCrypto,
      database,
      {} as RecurringTaskScheduler,
      createExecutingFireAndForgetInvokerForTest(),
    );
    const welcomeFinished = new Promise<void>(resolve => {
      finishWelcome = resolve;
    });
    vi.spyOn(Object.getPrototypeOf(mls), 'verifyLocalMLSKeyPackagesAmount').mockResolvedValue(undefined);
    vi.spyOn(mls, 'scheduleKeyMaterialRenewal').mockResolvedValue(undefined);
    vi.spyOn(mls, 'conversationExists').mockImplementation(async () => {
      return established;
    });
    vi.spyOn(mls, 'getEpoch').mockImplementation(async () => {
      return established ? 1n : 0n;
    });
    vi.spyOn(mls, 'getSafeEpoch').mockImplementation(() => {
      return task.resolve(established ? 1n : 0n);
    });
    vi.spyOn(mls, 'processWelcomeMessage').mockImplementation(async () => {
      await welcomeFinished;
      established = true;
      return new ConversationId(new TextEncoder().encode('group'));
    });
    vi.spyOn(mls, 'joinByExternalCommit').mockResolvedValue(undefined);
    vi.spyOn(mls, 'wipeConversation').mockResolvedValue(undefined);
    vi.spyOn(mls, 'tryEstablishingMLSGroup').mockResolvedValue(true);
    vi.spyOn(mls, 'decryptMessage').mockImplementation(async () => {
      if (!established) {
        throw new Error('Welcome has not established the group');
      }
      return DecryptedMessage.ApplicationMessage.new({
        identity: {credentialType: CredentialType.Basic, status: DeviceStatus.Valid, thumbprint: 'test'},
        senderClientId: createMLSClientId(sender, '0000000000000002'),
        plaintext: GenericMessage.encode({messageId: 'after-welcome', text: {content: 'Hello'}}).finish(),
      });
    });
    conversationService = new CoreConversationService(
      apiClient,
      {} as ProteusService,
      database,
      async () => {
        return groupId;
      },
      {} as SubconversationService,
      async () => {
        return false;
      },
      mls,
    );
    core.service = {...core.service, mls, conversation: conversationService} as NonNullable<Core['service']>;
    const store = new MemoryEngine();
    await store.init('mls-welcome-order');
    notifications = new NotificationService(apiClient, store, conversationService);
    notificationError = vi.fn();
    notifications.on(NotificationService.TOPIC.NOTIFICATION_ERROR, notificationError);

    const user = generateUser({id: sender.id, domain: sender.domain}, {assets: []});
    repository['userState'].users.push(user);
    const data = generateAPIConversation({
      id: conversationId,
      protocol: CONVERSATION_PROTOCOL.MLS,
      overwites: {group_id: groupId, epoch: 1, creator: sender.id, qualified_others: [sender]},
    });
    createEvent = {
      type: CONVERSATION_EVENT.CREATE,
      conversation: conversationId.id,
      qualified_conversation: conversationId,
      from: sender.id,
      time: '2026-11-27T08:43:37.544Z',
      data,
    } as ConversationCreateEvent;
    vi.spyOn(repository['conversationService'], 'getConversationById').mockResolvedValue(data);
    vi.spyOn(repository, 'updateParticipatingUserEntities').mockImplementation(async conversation => {
      return conversation;
    });
    vi.spyOn(Object.getPrototypeOf(repository), 'updateMessageUserEntities').mockImplementation(async message => {
      return message;
    });
    vi.spyOn(repository['conversationService'], 'saveConversationStateInDb').mockResolvedValue({} as never);
    vi.spyOn(repository, 'ensureConversationExists');
    groupCreation = vi.spyOn(Object.getPrototypeOf(repository), 'onGroupCreation');
  });

  afterEach(() => {
    amplify.unsubscribe(WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND, repository['onBackendConversationEvent']);
    finishWelcome?.();
    database?.close();
    factory.dispose();
    vi.restoreAllMocks();
    container.clearInstances();
  });

  function welcomeEvent(): BackendEvent {
    return {
      ...createEvent,
      type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
      time: '2026-11-27T08:43:38.915Z',
      data: 'd2VsY29tZQ==',
    };
  }

  async function receive(event: BackendEvent, source: NotificationSource): Promise<void> {
    for await (const payload of notifications.handleNotification({id: event.type, payload: [event]}, source)) {
      await factory.event_repository['handleIncomingEvent'](payload, source);
    }
  }

  async function waitForCreation(count = 1): Promise<void> {
    await waitFor(() => {
      expect(groupCreation).toHaveBeenCalledTimes(count);
      expect(repository['conversationState'].findConversation(conversationId)?.groupId).toBe(groupId);
    });
    const {conversationEntity, messageEntity} = await groupCreation.mock.results[count - 1].value;
    expect(messageEntity).toBeDefined();
    expect([...conversationEntity.messages(), ...conversationEntity.incomingMessages()]).toContain(messageEntity);
  }

  function expectNoMLSInitialization(): void {
    expect(notificationError).not.toHaveBeenCalled();
    expect(repository.ensureConversationExists).not.toHaveBeenCalled();
    expect(mls.joinByExternalCommit).not.toHaveBeenCalled();
    expect(mls.tryEstablishingMLSGroup).not.toHaveBeenCalled();
    expect(mls.wipeConversation).not.toHaveBeenCalled();
  }

  async function expectMessageAfterWelcome(source: NotificationSource): Promise<void> {
    const message = {
      ...createEvent,
      type: CONVERSATION_EVENT.MLS_MESSAGE_ADD,
      time: '2026-11-27T08:43:40.000Z',
      data: 'bWVzc2FnZQ==',
    } as BackendEvent;
    const payloads = [];
    for await (const payload of notifications.handleNotification({id: 'message', payload: [message]}, source)) {
      payloads.push(payload);
    }
    expect(payloads).toHaveLength(1);
    expect(payloads[0].decryptedData?.text?.content).toBe('Hello');
    expect(mls.processWelcomeMessage).toHaveBeenCalledTimes(1);
    expect(notificationError).not.toHaveBeenCalled();
  }

  it.each([NotificationSource.NOTIFICATION_STREAM, NotificationSource.WEBSOCKET])(
    'handles create before a delayed welcome through notification dispatch (%s)',
    async source => {
      await receive(createEvent, source);
      const welcome = receive(welcomeEvent(), source);
      try {
        await waitFor(() => {
          expect(mls.processWelcomeMessage).toHaveBeenCalledTimes(1);
        });
        await waitForCreation();
        expect(established).toBe(false);
        expectNoMLSInitialization();
      } finally {
        finishWelcome();
        await welcome;
      }

      // A later create after welcome must preserve the crypto group, too.
      await receive({...createEvent, time: '2026-11-27T08:43:39.000Z'}, source);
      await waitForCreation(2);
      expect(established).toBe(true);
      expectNoMLSInitialization();
      await expectMessageAfterWelcome(source);
    },
  );

  it.each([NotificationSource.NOTIFICATION_STREAM, NotificationSource.WEBSOCKET])(
    'handles a welcome before the conversation entity exists (%s)',
    async source => {
      finishWelcome();
      await receive(welcomeEvent(), source);
      expect(repository['conversationState'].findConversation(conversationId)).toBeUndefined();
      await receive({...createEvent, time: '2026-11-27T08:43:39.000Z'}, source);
      await waitForCreation();
      expect(established).toBe(true);
      expectNoMLSInitialization();
      await expectMessageAfterWelcome(source);
    },
  );

  it('does not initialize MLS when rebuilding a creation message from history', async () => {
    await receive(createEvent, NotificationSource.NOTIFICATION_STREAM);
    await waitForCreation();
    const conversation = repository['conversationState'].findConversation(conversationId);
    if (!conversation) {
      throw new Error('Conversation was not created');
    }
    await repository['onGroupCreation'](conversation, EventBuilder.buildGroupCreation(conversation));
    expectNoMLSInitialization();
  });

  it('still ensures MLS membership before adding other devices in the explicit guest-link flow', async () => {
    const [conversation] = repository.mapConversations([createEvent.data]);
    const order: string[] = [];
    vi.spyOn(repository, 'ensureConversationExists').mockImplementation(async () => {
      order.push('join');
    });
    vi.spyOn(conversationService, 'addUsersToMLSConversation').mockImplementation(async () => {
      order.push('add-devices');
      return {conversation: createEvent.data, failedToAdd: []};
    });
    await repository['addOtherSelfUserClientsToMLSConversation'](conversation);
    expect(order).toEqual(['join', 'add-devices']);
  });

  it('still joins missing groups during startup when no welcome was received', async () => {
    const [conversation] = repository.mapConversations([createEvent.data]);
    vi.spyOn(repository['conversationService'], 'getSafeConversationById').mockReturnValue(
      task.resolve(createEvent.data),
    );
    vi.spyOn(conversationService, 'joinByExternalCommit').mockResolvedValue(undefined);
    await initMLSGroupConversations([conversation], repository, {core});
    expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(conversationId);
  });
});
