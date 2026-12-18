/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import {afterEach, describe, expect, it, type Mock, type MockInstance, vi} from 'vitest';

import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {MessageSendingState} from '../../core/conversation/message/message.types';
import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';

import {Account} from '../../core/account';
import {Confirmation, GenericMessage, LegalHoldStatus} from '@wireapp/protocol-messaging';
import {WebAppEvents} from '../../webAppEvents';

import {AssetRepository} from '../assets/assetRepository';
import {AudioRepository} from '../audio/audioRepository';
import {PrimaryModal} from '../../components/modals/primaryModal';
import {ClientEntity} from '../client/clientEntity';
import {ClientState} from '../client/clientState';
import {ConnectionEntity} from '../connection/connectionEntity';
import {CryptographyRepository} from '../cryptography/cryptographyRepository';
import {Conversation} from '../entity/conversation';
import {Button} from '../entity/message/button';
import {CompositeMessage} from '../entity/message/compositeMessage';
import {ContentMessage} from '../entity/message/contentMessage';
import {Message} from '../entity/message/message';
import {Text} from '../entity/message/text';
import {User} from '../entity/user/user';
import {EventRepository} from '../event/eventRepository';
import {ClientEvent} from '../event/client';
import {RECEIPT_MODE} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import {EventService} from '../event/eventService';
import {PropertiesRepository} from '../properties/propertiesRepository';
import type {ReactionMap} from '../storage/record/eventRecord';
import {TeamState} from '../team/teamState';
import {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';
import {ConversationError} from '../../error/conversationError';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {MessageTimer} from '../../core/conversation/messageTimer/messageTimer';
import {generateQualifiedId} from '../../../../test/helper/userGenerator';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../util/test/translateForTest';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../commons/util/testUtils';
import {createUuid} from '../../util/uuid';
import type {APIClient} from '../../service/apiClientSingleton';

import {ConversationRepository} from './conversationRepository';
import {ConversationMapper} from './conversationMapper';
import {ConversationState} from './conversationState';
import {EventMapper} from './eventMapper';
import {MessageRepository} from './messageRepository';
import {ConversationVerificationState} from './conversationVerificationState';

import {StatusType} from '../../message/statusType';
import {ServerTimeHandler, serverTimeHandler} from '../../time/serverTimeHandler';

const selfUser = new User('selfid', '', translateForTest);
selfUser.isMe = true;

const commonSendResponse = {
  onClientMismatch: expect.any(Function),
  protocol: CONVERSATION_PROTOCOL.PROTEUS,
};

type MessageRepositoryDependencies = {
  assetRepository: AssetRepository;
  clientState: ClientState;
  conversationRepository: () => ConversationRepository;
  core: Account;
  cryptographyRepository: CryptographyRepository;
  eventRepository: EventRepository;
  propertiesRepository: PropertiesRepository;
  serverTimeHandler: ServerTimeHandler;
  translate: Translate;
  audioRepository: AudioRepository;
  userRepository: UserRepository;
  userState: UserState;
  conversationState: ConversationState;
  fireAndForgetInvoker: FireAndForgetInvoker;
  eventMapper: EventMapper;
};

type MessageRepositoryPrivateMethodsForTest = {
  sendAndInjectMessage: (message: GenericMessage) => Promise<unknown>;
  updateMessageAsFailed: () => Promise<void>;
  updateMessageAsSent: () => Promise<void>;
};

const messageRepositoriesForSubscriptionCleanup = new Set<MessageRepository>();
const audioRepositoriesForSubscriptionCleanup = new Set<AudioRepository>();

function disposeMessageRepositorySubscriptionsForTest(): void {
  messageRepositoriesForSubscriptionCleanup.forEach(messageRepository => {
    amplify.unsubscribe(
      WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE,
      messageRepository['setNotificationHandlingState'],
    );
    amplify.unsubscribe(WebAppEvents.USER.SET_AVAILABILITY, messageRepository['sendAvailabilityStatus']);
  });
  messageRepositoriesForSubscriptionCleanup.clear();

  audioRepositoriesForSubscriptionCleanup.forEach(audioRepository => {
    amplify.unsubscribe(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, audioRepository['setMutedState']);
    amplify.unsubscribe(WebAppEvents.PROPERTIES.UPDATED, audioRepository['updatedProperties']);
    amplify.unsubscribe(WebAppEvents.PROPERTIES.UPDATE.SOUND_ALERTS, audioRepository['setAudioPreference']);
  });
  audioRepositoriesForSubscriptionCleanup.clear();
}

function getConversationServiceForTest(core: Account): NonNullable<NonNullable<Account['service']>['conversation']> {
  const service = requireValueForTest(core.service);

  return requireValueForTest(service.conversation);
}

async function buildMessageRepository(
  translate: Translate,
): Promise<[MessageRepository, MessageRepositoryDependencies]> {
  const userState = new UserState();
  userState.self(selfUser);
  const clientState = new ClientState();
  clientState.currentClient = new ClientEntity(true, '');
  const core = createCoreTestFixture({
    service: {conversation: {send: vi.fn(), messageTimer: new MessageTimer()}},
  });

  const teamState = new TeamState();
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const apiClientForEventMapper = {context: undefined} as unknown as APIClient;
  const eventMapper = new EventMapper(apiClientForEventMapper, translate);

  const conversationState = new ConversationState(userState);
  const selfConversation = new Conversation(selfUser.id, '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  selfConversation.selfUser(selfUser);
  conversationState.conversations([selfConversation]);
  const conversationRepository = {checkMessageTimer: vi.fn()} as unknown as ConversationRepository;
  const dependencies = {
    conversationRepository: () => {
      return conversationRepository;
    },
    cryptographyRepository: new CryptographyRepository(core),
    eventRepository: new EventRepository(new EventService({} as any), {} as any, {} as any, fireAndForgetInvoker),
    propertiesRepository: new PropertiesRepository({} as any, {} as any, translate, fireAndForgetInvoker),
    serverTimeHandler: serverTimeHandler,
    userRepository: {
      findUserById: vi.fn(),
      assignAllClients: vi.fn().mockResolvedValue(true),
    } as unknown as UserRepository,
    assetRepository: {} as AssetRepository,
    audioRepository: new AudioRepository(),
    translate,
    fireAndForgetInvoker,
    outbox: undefined,
    userState,
    clientState,
    conversationState,
    teamState,
    core,
    eventMapper,
  };

  const deps = Object.values(dependencies) as ConstructorParameters<typeof MessageRepository>;
  const messageRepository = new MessageRepository(...deps);
  messageRepositoriesForSubscriptionCleanup.add(messageRepository);
  audioRepositoriesForSubscriptionCleanup.add(dependencies.audioRepository);
  vi.spyOn(messageRepository as any, 'updateMessageAsSent').mockReturnValue(undefined);
  return [messageRepository, dependencies];
}

describe('MessageRepository', () => {
  afterEach(() => {
    disposeMessageRepositorySubscriptionsForTest();
    vi.restoreAllMocks();
  });

  const generateConversation = (
    conversation_type = CONVERSATION_TYPE.REGULAR,
    connection_status = ConnectionStatus.ACCEPTED,
  ): Conversation => {
    const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.type(conversation_type);

    const connectionEntity = new ConnectionEntity();
    connectionEntity.conversationId = conversation.qualifiedId;
    connectionEntity.status(connection_status);
    conversation.connection(connectionEntity);
    conversation.legalHoldStatus(LegalHoldStatus.DISABLED);

    conversation.selfUser(selfUser);
    conversation.participating_user_ets.push(selfUser);

    return conversation;
  };

  const successPayload = {
    sentAt: new Date().toISOString(),
    id: createUuid(),
    state: MessageSendingState.OUTGOING_SENT,
  };

  describe('uploadFiles', () => {
    it('observes every detached upload failure while returning immediately', async () => {
      const [messageRepository, {fireAndForgetInvoker}] = await buildMessageRepository(translateForTest);
      const uploadError = new Error('Upload failed');
      const uploadFileTarget = messageRepository as unknown as Record<
        string,
        (...values: unknown[]) => Promise<unknown>
      >;
      const uploadFile = vi.spyOn(uploadFileTarget, 'uploadFile').mockRejectedValue(uploadError);
      const conversation = generateConversation();

      const returnValue = messageRepository.uploadFiles(conversation, [new Blob(['first']), new Blob(['second'])]);

      expect(returnValue).toBeUndefined();
      expect(uploadFile).toHaveBeenCalledTimes(2);

      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [uploadError, uploadError]);
    });
  });

  describe('read receipts after migration', () => {
    it.each([
      [CONVERSATION_PROTOCOL.PROTEUS, true],
      [CONVERSATION_PROTOCOL.MIXED, true],
      [CONVERSATION_PROTOCOL.MLS, true],
    ])('requests read receipts for one-to-one pings with protocol %s: %s', async (protocol, expected) => {
      const [messageRepository, {core, eventRepository, propertiesRepository}] =
        await buildMessageRepository(translateForTest);
      propertiesRepository.receiptMode(RECEIPT_MODE.ON);
      const send = vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);
      const conversation = generateConversation(CONVERSATION_TYPE.ONE_TO_ONE);
      ConversationMapper.updateProperties(conversation, {protocol});

      await messageRepository.sendPing(conversation);

      const [sendOptions] = requireValueForTest(send.mock.calls.at(0));
      expect(sendOptions.payload.knock?.expectsReadConfirmation).toBe(expected);
    });

    it.each([
      [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.REGULAR, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.REGULAR, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR, false],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.ONE_TO_ONE, true],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.ONE_TO_ONE, true],
      [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_TYPE.ONE_TO_ONE, true],
    ])('checks the current protocol %s and conversation type %s before sending', async (protocol, type, shouldSend) => {
      const [messageRepository] = await buildMessageRepository(translateForTest);
      const send = vi
        .spyOn(messageRepository as unknown as MessageRepositoryPrivateMethodsForTest, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation(type);
      conversation.receiptMode(RECEIPT_MODE.ON);
      const message = new ContentMessage('unread-message', translateForTest);
      message.type = ClientEvent.CONVERSATION.MESSAGE_ADD;
      message.user(new User('sender', '', translateForTest));
      message.expectsReadConfirmation = true;

      // The message was received before migration; group metadata may still be missing.
      ConversationMapper.updateProperties(conversation, {protocol});
      await messageRepository.sendConfirmationStatus(conversation, message, Confirmation.Type.READ, [message]);

      expect(send).toHaveBeenCalledTimes(shouldSend ? 1 : 0);
    });
  });

  describe('updateClearedTimestamp', () => {
    it.each([
      {lastKnownTimestamp: 0, clearedTimestamp: 1, updatesTimestamp: false, sendsClearedMessage: false},
      {lastKnownTimestamp: Number.NaN, clearedTimestamp: 1, updatesTimestamp: false, sendsClearedMessage: false},
      {lastKnownTimestamp: 1, clearedTimestamp: false, updatesTimestamp: true, sendsClearedMessage: false},
      {lastKnownTimestamp: 1, clearedTimestamp: 0, updatesTimestamp: true, sendsClearedMessage: false},
      {lastKnownTimestamp: 1, clearedTimestamp: Number.NaN, updatesTimestamp: true, sendsClearedMessage: false},
      {lastKnownTimestamp: 1, clearedTimestamp: -1, updatesTimestamp: true, sendsClearedMessage: true},
      {lastKnownTimestamp: 1, clearedTimestamp: 1, updatesTimestamp: true, sendsClearedMessage: true},
      {lastKnownTimestamp: -1, clearedTimestamp: -1, updatesTimestamp: true, sendsClearedMessage: true},
    ] as const)(
      'preserves clear-message sending for timestamps $lastKnownTimestamp / $clearedTimestamp',
      async options => {
        const {lastKnownTimestamp, clearedTimestamp, updatesTimestamp, sendsClearedMessage} = options;
        const [messageRepository, {core, conversationState}] = await buildMessageRepository(translateForTest);
        const selfConversation = requireValueForTest(conversationState.conversations().at(0));
        selfConversation.type(CONVERSATION_TYPE.SELF);
        const send = vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
        const conversation = generateConversation();
        vi.spyOn(conversation, 'getLastKnownTimestamp').mockReturnValue(lastKnownTimestamp);
        const setTimestamp = vi.spyOn(conversation, 'setTimestamp').mockReturnValue(clearedTimestamp);

        await messageRepository.updateClearedTimestamp(conversation);

        expect(setTimestamp).toHaveBeenCalledTimes(updatesTimestamp ? 1 : 0);
        expect(send).toHaveBeenCalledTimes(sendsClearedMessage ? 1 : 0);
        if (sendsClearedMessage) {
          const [sendOptions] = requireValueForTest(send.mock.calls.at(0));

          expect(sendOptions.payload.content).toBe('cleared');
        }
      },
    );
  });

  describe('sendPing', () => {
    it.each([
      {timerMilliseconds: 0, wrapsInEphemeral: false},
      {timerMilliseconds: Number.NaN, wrapsInEphemeral: false},
      {timerMilliseconds: -1, wrapsInEphemeral: true},
      {timerMilliseconds: 1, wrapsInEphemeral: true},
    ])('preserves timer truthiness for $timerMilliseconds milliseconds', async options => {
      const {timerMilliseconds, wrapsInEphemeral} = options;
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      const send = vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);
      const conversation = generateConversation();
      vi.spyOn(conversation, 'messageTimer').mockReturnValue(timerMilliseconds);

      await messageRepository.sendPing(conversation);

      const [sendOptions] = requireValueForTest(send.mock.calls.at(0));
      const actualPayload = sendOptions.payload;
      expect(actualPayload.content).toBe(wrapsInEphemeral ? 'ephemeral' : 'knock');
      if (wrapsInEphemeral) {
        expect(actualPayload.ephemeral?.expireAfterMillis).toBe(timerMilliseconds);
      }
    });

    it('sends a ping', async () => {
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);
      const conversation = generateConversation();

      await messageRepository.sendPing(conversation);
      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith({
        ...commonSendResponse,
        conversationId: conversation.qualifiedId,
        nativePush: true,
        payload: expect.objectContaining({knock: expect.objectContaining({hotKnock: false})}),
        targetMode: undefined,
        userIds: expect.any(Object),
      });
    });

    it('keeps the default retries when the outbox is off', async () => {
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      await messageRepository.sendPing(generateConversation());

      const [sendParams] = vi.mocked(getConversationServiceForTest(core).send).mock.calls[0];
      expect(sendParams.failFast).toBeUndefined();
    });
  });

  describe('sending and injecting a message', () => {
    type SendAndInjectOptions = {silentDegradationWarning?: boolean; skipInjection?: boolean};
    type SendAndInjectPrivateMethodsForTest = {
      sendAndInjectMessage: (
        message: GenericMessage,
        conversation: Conversation,
        options?: SendAndInjectOptions,
      ) => Promise<{state: unknown}>;
      injectOptimisticMessage: (payload: GenericMessage, conversation: Conversation) => Promise<boolean>;
      sendMessageToBackend: (payload: GenericMessage, conversation: Conversation) => Promise<unknown>;
      generateRecipients: () => Promise<unknown>;
      updateMessageAsFailed: (conversation: Conversation, messageId: string, error: unknown) => Promise<void>;
    };

    type SendAndInjectSetup = {
      privateMethods: SendAndInjectPrivateMethodsForTest;
      clientState: ClientState;
      generateRecipients: MockInstance;
      calls: string[];
      send: MockInstance;
      injectEvent: MockInstance;
      requestPermission: MockInstance;
      updateMessageAsFailed: MockInstance;
      conversation: Conversation;
    };

    const buildKnock = (): GenericMessage => {
      return new GenericMessage({messageId: createUuid(), knock: {hotKnock: false}});
    };

    const setup = async (): Promise<SendAndInjectSetup> => {
      const [messageRepository, {core, eventRepository, clientState}] = await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      const privateMethods = messageRepository as unknown as SendAndInjectPrivateMethodsForTest;
      const calls: string[] = [];
      const conversationService = getConversationServiceForTest(core);
      vi.spyOn(conversationService.messageTimer, 'setConversationLevelTimer').mockImplementation(() => {
        calls.push('timer');
      });
      const generateRecipients = vi.spyOn(privateMethods, 'generateRecipients').mockImplementation(async () => {
        calls.push('recipients');
        return {};
      });
      const send = vi.spyOn(conversationService, 'send').mockImplementation(async () => {
        calls.push('send');
        return successPayload;
      });
      const injectEvent = vi.spyOn(eventRepository, 'injectEvent').mockImplementation(async () => {
        calls.push('inject');
      });
      const requestPermission = vi
        .spyOn(messageRepository, 'requestUserSendingPermission')
        .mockImplementation(async () => {
          calls.push('prompt');
          return true;
        });
      const updateMessageAsFailed = vi.spyOn(privateMethods, 'updateMessageAsFailed').mockResolvedValue(undefined);
      return {
        privateMethods,
        clientState,
        generateRecipients,
        calls,
        send,
        injectEvent,
        requestPermission,
        updateMessageAsFailed,
        conversation: generateConversation(),
      };
    };

    it('prepares the send, injects, asks the prompt, then sends', async () => {
      const {privateMethods, calls, conversation} = await setup();

      const result = await privateMethods.sendAndInjectMessage(buildKnock(), conversation);

      expect(calls).toEqual(['timer', 'recipients', 'inject', 'prompt', 'send']);
      expect(result.state).toBe(MessageSendingState.OUTGOING_SENT);
    });

    it('skips the injection when skipInjection is set', async () => {
      const {privateMethods, calls, conversation} = await setup();

      await privateMethods.sendAndInjectMessage(buildKnock(), conversation, {skipInjection: true});

      expect(calls).toEqual(['timer', 'recipients', 'prompt', 'send']);
    });

    it('skips the prompt when silentDegradationWarning is set', async () => {
      const {privateMethods, calls, conversation} = await setup();

      await privateMethods.sendAndInjectMessage(buildKnock(), conversation, {silentDegradationWarning: true});

      expect(calls).toEqual(['timer', 'recipients', 'inject', 'send']);
    });

    it('does not send when the user declines the prompt', async () => {
      const {privateMethods, calls, requestPermission, conversation} = await setup();
      requestPermission.mockResolvedValue(false);

      const result = await privateMethods.sendAndInjectMessage(buildKnock(), conversation);

      expect(calls).toEqual(['timer', 'recipients', 'inject']);
      expect(result.state).toBe(MessageSendingState.CANCELED);
    });

    it('skips the prompt but still sends when there is no client id to inject with', async () => {
      const {privateMethods, calls, clientState, conversation} = await setup();
      clientState.currentClient = new ClientEntity(true, '');

      const result = await privateMethods.sendAndInjectMessage(buildKnock(), conversation);

      expect(calls).toEqual(['timer', 'recipients', 'send']);
      expect(result.state).toBe(MessageSendingState.OUTGOING_SENT);
    });

    it('lets a recipients failure propagate before injecting or marking the message failed', async () => {
      const {privateMethods, calls, generateRecipients, updateMessageAsFailed, conversation} = await setup();
      const error = new Error('no recipients');
      generateRecipients.mockRejectedValue(error);

      await expect(privateMethods.sendAndInjectMessage(buildKnock(), conversation)).rejects.toBe(error);

      expect(calls).toEqual(['timer']);
      expect(updateMessageAsFailed).not.toHaveBeenCalled();
    });

    it('marks the message as failed when the send throws', async () => {
      const {privateMethods, send, updateMessageAsFailed, conversation} = await setup();
      const error = new Error('offline');
      send.mockRejectedValue(error);
      const message = buildKnock();

      const result = await privateMethods.sendAndInjectMessage(message, conversation);

      expect(updateMessageAsFailed).toHaveBeenCalledWith(conversation, message.messageId, error);
      expect(result.state).toBe('FAILED');
    });

    describe('sendMessageToBackend', () => {
      it('rethrows what the send throws without marking the message as failed', async () => {
        const {privateMethods, send, updateMessageAsFailed, injectEvent, requestPermission, conversation} =
          await setup();
        const error = new Error('offline');
        send.mockRejectedValue(error);

        await expect(privateMethods.sendMessageToBackend(buildKnock(), conversation)).rejects.toBe(error);

        expect(updateMessageAsFailed).not.toHaveBeenCalled();
        expect(injectEvent).not.toHaveBeenCalled();
        expect(requestPermission).not.toHaveBeenCalled();
      });

      it('marks the message as sent once the backend accepted it', async () => {
        const {privateMethods, conversation} = await setup();
        const updateMessageAsSent = vi.spyOn(privateMethods as any, 'updateMessageAsSent');
        const message = buildKnock();

        await privateMethods.sendMessageToBackend(message, conversation);

        expect(updateMessageAsSent).toHaveBeenCalledWith(
          conversation,
          message.messageId,
          successPayload.sentAt,
          undefined,
        );
      });
    });

    describe('injectOptimisticMessage', () => {
      it('injects the message without sending it', async () => {
        const {privateMethods, calls, send, conversation} = await setup();

        const injected = await privateMethods.injectOptimisticMessage(buildKnock(), conversation);

        expect(injected).toBe(true);
        expect(calls).toEqual(['inject']);
        expect(send).not.toHaveBeenCalled();
      });

      it('reports that nothing was injected when there is no client id', async () => {
        const {privateMethods, calls, clientState, conversation} = await setup();
        clientState.currentClient = new ClientEntity(true, '');

        const injected = await privateMethods.injectOptimisticMessage(buildKnock(), conversation);

        expect(injected).toBe(false);
        expect(calls).toEqual([]);
      });
    });
  });

  describe('requestUserSendingPermission', () => {
    it('uses injected translate for degraded conversation modal copy', async () => {
      const translate = ((translationKey: string) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const [messageRepository] = await buildMessageRepository(translate);
      const showModalSpy = vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
        return undefined;
      });
      const conversation = generateConversation();
      const unverifiedUser = new User(createUuid(), '', translateForTest);

      unverifiedUser.name('Alice');
      conversation.getUsersWithUnverifiedClients = () => {
        return [unverifiedUser];
      };
      conversation.verification_state(ConversationVerificationState.DEGRADED);

      const permissionPromise = messageRepository.requestUserSendingPermission(conversation, false);

      expect(showModalSpy).toHaveBeenCalledTimes(1);

      const [, modalOptions] = showModalSpy.mock.calls[0];
      assertNotNullOrUndefined(modalOptions.primaryAction);
      assertNotNullOrUndefined(modalOptions.text);
      assertNotNullOrUndefined(modalOptions.close);
      expect(modalOptions.primaryAction.text).toBe('translated:modalConversationNewDeviceAction');
      expect(modalOptions.text.message).toBe('translated:modalConversationNewDeviceMessage');
      expect(modalOptions.text.title).toBe('translated:modalConversationNewDeviceHeadlineOne');

      modalOptions.close();

      await expect(permissionPromise).resolves.toBe(false);
    });
  });

  describe('sendMessageEdit', () => {
    it('sends an edit message if original message exists', async () => {
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      const originalMessage = new ContentMessage(createUuid(), translateForTest);
      originalMessage.assets.push(new Text(createUuid(), 'old text'));
      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      await messageRepository.sendMessageEdit(conversation, 'new text', originalMessage, []);
      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith({
        ...commonSendResponse,
        conversationId: conversation.qualifiedId,
        nativePush: true,
        payload: expect.objectContaining({
          edited: expect.objectContaining({
            replacingMessageId: originalMessage.id,
            text: expect.objectContaining({content: 'new text'}),
          }),
        }),
        targetMode: undefined,
        userIds: expect.any(Object),
      });
    });

    it('sends an edit multipart message if original message has multipart asset', async () => {
      const {Multipart} = await import('../entity/message/multipart');

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      const originalMessage = new ContentMessage(createUuid(), translateForTest);
      const attachments = [{cellAsset: {uuid: 'test-cell-id', contentType: 'application/vnd.wire-cells'}}];
      const multipartAsset = new Multipart({id: createUuid(), text: 'old text', attachments});
      originalMessage.assets.push(multipartAsset);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      await messageRepository.sendMessageEdit(conversation, 'new text', originalMessage, []);

      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith({
        ...commonSendResponse,
        conversationId: conversation.qualifiedId,
        nativePush: true,
        payload: expect.objectContaining({
          edited: expect.objectContaining({
            replacingMessageId: originalMessage.id,
            multipart: expect.objectContaining({
              text: expect.objectContaining({content: 'new text'}),
              attachments: expect.any(Array),
            }),
          }),
        }),
        targetMode: undefined,
        userIds: expect.any(Object),
      });
    });

    it('preserves attachments when editing multipart message', async () => {
      const {Multipart} = await import('../entity/message/multipart');

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      const cellId1 = 'cell-uuid-1';
      const cellId2 = 'cell-uuid-2';
      const attachments = [
        {cellAsset: {uuid: cellId1, contentType: 'application/vnd.wire-cells'}},
        {cellAsset: {uuid: cellId2, contentType: 'application/vnd.wire-cells'}},
      ];

      const originalMessage = new ContentMessage(createUuid(), translateForTest);
      const multipartAsset = new Multipart({id: createUuid(), text: 'original text', attachments});
      originalMessage.assets.push(multipartAsset);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      await messageRepository.sendMessageEdit(conversation, 'edited text', originalMessage, []);

      const sendCall = (getConversationServiceForTest(core).send as Mock).mock.calls[0][0];
      expect(sendCall.payload.edited.multipart.text).toEqual(expect.objectContaining({content: 'edited text'}));
      expect(sendCall.payload.edited.multipart.attachments).toHaveLength(2);
      expect(sendCall.payload.edited.multipart.attachments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            cellAsset: expect.objectContaining({uuid: cellId1, contentType: 'application/vnd.wire-cells'}),
          }),
          expect.objectContaining({
            cellAsset: expect.objectContaining({uuid: cellId2, contentType: 'application/vnd.wire-cells'}),
          }),
        ]),
      );
    });

    it('handles empty attachments array when editing multipart message', async () => {
      const {Multipart} = await import('../entity/message/multipart');

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      const originalMessage = new ContentMessage(createUuid(), translateForTest);
      const multipartAsset = new Multipart({id: createUuid(), text: 'original text', attachments: []});
      originalMessage.assets.push(multipartAsset);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      await messageRepository.sendMessageEdit(conversation, 'edited text', originalMessage, []);

      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith({
        ...commonSendResponse,
        conversationId: conversation.qualifiedId,
        nativePush: true,
        payload: expect.objectContaining({
          edited: expect.objectContaining({
            replacingMessageId: originalMessage.id,
            multipart: expect.objectContaining({
              text: expect.objectContaining({content: 'edited text'}),
            }),
          }),
        }),
        targetMode: undefined,
        userIds: expect.any(Object),
      });
    });

    it('filters out falsy attachments when editing multipart message', async () => {
      const {Multipart} = await import('../entity/message/multipart');

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      const cellId = 'valid-cell-id';
      const attachments = [
        {cellAsset: {uuid: cellId, contentType: 'application/vnd.wire-cells'}},
        null,
        undefined,
        {cellAsset: {uuid: 'another-cell-id', contentType: 'application/vnd.wire-cells'}},
      ] as any;

      const originalMessage = new ContentMessage(createUuid(), translateForTest);
      const multipartAsset = new Multipart({id: createUuid(), text: 'original text', attachments});
      originalMessage.assets.push(multipartAsset);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      await messageRepository.sendMessageEdit(conversation, 'edited text', originalMessage, []);

      const sendCall = (getConversationServiceForTest(core).send as Mock).mock.calls[0][0];
      const resultAttachments = sendCall.payload.edited.multipart.attachments;

      // Should have 2 valid attachments (null and undefined filtered out)
      expect(resultAttachments).toHaveLength(2);
      expect(resultAttachments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            cellAsset: expect.objectContaining({uuid: cellId, contentType: 'application/vnd.wire-cells'}),
          }),
          expect.objectContaining({
            cellAsset: expect.objectContaining({uuid: 'another-cell-id', contentType: 'application/vnd.wire-cells'}),
          }),
        ]),
      );
      expect(sendCall.payload.edited.multipart.text).toEqual(expect.objectContaining({content: 'edited text'}));
    });
  });

  describe('given a button action confirmation message', () => {
    it('when the message is sent, then should send without targeted parameters and update local state of button', async () => {
      // given
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      // Spy on the internal method that sendButtonAction actually calls
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(undefined);

      // Create a mock message entity with primary_key for updateEventSequentially
      const mockMessageEntity = new CompositeMessage(createUuid(), translateForTest);
      mockMessageEntity.primary_key = 'test-primary-key';

      const getMessageInConversationIdSpy = vi
        .spyOn(messageRepository as any, 'getMessageInConversationById')
        .mockResolvedValue(mockMessageEntity);

      // Mock the eventService.updateEventSequentially method
      const updateEventSequentiallySpy = vi
        .spyOn(eventRepository.eventService, 'updateEventSequentially')
        .mockResolvedValue(1);

      const buttonId = createUuid();
      const theNewButton = [new Button(buttonId, 'Button 1')];
      const originalMessage = new CompositeMessage(createUuid(), translateForTest);

      // Set the sender properly, as sendButtonAction expects the message to have a senderId check
      originalMessage.user(selfUser);
      originalMessage.from = selfUser.id;

      originalMessage.errorButtonId(undefined);
      originalMessage.assets.push(...theNewButton);

      // Mock getSelectionChange to return changes (simulating that button selection creates changes)
      const mockChanges = {selected_button_id: buttonId, version: 1};
      vi.spyOn(originalMessage, 'getSelectionChange').mockReturnValue(mockChanges);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      // when
      await messageRepository.sendButtonAction(conversation, originalMessage, buttonId);

      // then - send message is called without targetMode or recipients
      expect(sendAndInjectMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          buttonAction: expect.objectContaining({
            buttonId: buttonId,
            referenceMessageId: originalMessage.id,
          }),
          messageId: expect.any(String),
        }),
        conversation,
        expect.objectContaining({
          nativePush: false,
          skipInjection: true,
        }),
      );
      expect(getMessageInConversationIdSpy).toHaveBeenCalledWith(conversation, originalMessage.id);

      // Verify that updateEventSequentially is called with the expected parameters
      expect(updateEventSequentiallySpy).toHaveBeenCalledWith({
        primary_key: mockMessageEntity.primary_key,
        ...mockChanges,
      });
    });

    it('when no changes are returned, then no update should be called', async () => {
      // given
      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);

      // Spy on the internal method that sendButtonAction actually calls
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(undefined);

      // Create a mock message entity with primary_key for updateEventSequentially
      const mockMessageEntity = new CompositeMessage(createUuid(), translateForTest);
      mockMessageEntity.primary_key = 'test-primary-key';

      vi.spyOn(messageRepository as any, 'getMessageInConversationById').mockResolvedValue(mockMessageEntity);

      // Mock the eventService.updateEventSequentially method
      const updateEventSequentiallySpy = vi
        .spyOn(eventRepository.eventService, 'updateEventSequentially')
        .mockResolvedValue(1);

      const buttonId = createUuid();
      const theNewButton = [new Button(buttonId, 'Button 1')];
      const originalMessage = new CompositeMessage(createUuid(), translateForTest);

      // Set the sender properly, as sendButtonAction expects the message to have a senderId check
      originalMessage.user(selfUser);
      originalMessage.from = selfUser.id;

      originalMessage.errorButtonId(undefined);
      originalMessage.assets.push(...theNewButton);

      // Mock getSelectionChange to return false (no changes)
      vi.spyOn(originalMessage, 'getSelectionChange').mockReturnValue(false);

      const conversation = generateConversation();
      conversation.addMessage(originalMessage);

      // when
      await messageRepository.sendButtonAction(conversation, originalMessage, buttonId);

      // then - verify updateEventSequentially is NOT called when there are no changes
      expect(sendAndInjectMessageSpy).not.toHaveBeenCalled();
      expect(updateEventSequentiallySpy).not.toHaveBeenCalled();
    });
  });

  describe('sendTextWithLinkPreview', () => {
    it('sends a text message', async () => {
      const [messageRepository, {eventRepository, core, propertiesRepository}] =
        await buildMessageRepository(translateForTest);
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository, 'injectEvent').mockReturnValue(Promise.resolve());
      const conversation = generateConversation();
      await messageRepository.sendTextWithLinkPreview({conversation, textMessage: 'hello there', mentions: []});
      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith({
        ...commonSendResponse,
        conversationId: conversation.qualifiedId,
        nativePush: true,
        payload: expect.objectContaining({text: expect.objectContaining({content: 'hello there'})}),
        targetMode: undefined,
        userIds: expect.any(Object),
      });
    });

    it('does not wait for an added message when an existing message id is provided', async () => {
      const [messageRepository, {clientState, propertiesRepository}] = await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation();

      await messageRepository.sendTextWithLinkPreview({
        conversation,
        textMessage: 'hello there',
        mentions: [],
        messageId: createUuid(),
      });

      expect(sendAndInjectMessageSpy).toHaveBeenCalledTimes(1);
    });

    it('does not create a message-added waiter when there is no current client id', async () => {
      const [messageRepository, {clientState, propertiesRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      clientState.currentClient = undefined;
      const subscribeSpy = vi.spyOn(amplify, 'subscribe');
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation();

      await messageRepository.sendTextWithLinkPreview({conversation, textMessage: 'hello there', mentions: []});

      expect(sendAndInjectMessageSpy).toHaveBeenCalledTimes(1);
      expect(subscribeSpy).not.toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
      expect(unsubscribeSpy).not.toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
    });

    it('waits for and repairs the exact added message for a new text message', async () => {
      const [messageRepository, {clientState, eventRepository, propertiesRepository}] =
        await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const subscribeSpy = vi.spyOn(amplify, 'subscribe');
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const updateEventSpy = vi.spyOn(eventRepository.eventService, 'updateEvent');
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation();
      const sendPromise = messageRepository.sendTextWithLinkPreview({
        conversation,
        textMessage: 'hello there',
        mentions: [],
      });

      await Promise.resolve();

      const sentTextMessage = sendAndInjectMessageSpy.mock.calls[0][0];
      const addedMessageEntity = new Message(sentTextMessage.messageId, undefined, translateForTest);
      addedMessageEntity.conversation_id = conversation.id;
      addedMessageEntity.status(StatusType.SENDING);
      conversation.addMessage(addedMessageEntity);

      await sendPromise;

      expect(addedMessageEntity.status()).toBe(StatusType.SENT);
      expect(sendAndInjectMessageSpy).toHaveBeenCalledTimes(1);
      expect(subscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
      expect(unsubscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
      expect(updateEventSpy).not.toHaveBeenCalled();
    });

    it('does not downgrade an already delivered added message', async () => {
      const [messageRepository, {clientState, conversationRepository, propertiesRepository}] =
        await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation();
      const sendPromise = messageRepository.sendTextWithLinkPreview({
        conversation,
        textMessage: 'hello there',
        mentions: [],
      });

      await Promise.resolve();

      const sentTextMessage = sendAndInjectMessageSpy.mock.calls[0][0];
      const addedMessageEntity = new Message(sentTextMessage.messageId, undefined, translateForTest);
      addedMessageEntity.conversation_id = conversation.id;
      addedMessageEntity.status(StatusType.DELIVERED);
      conversation.addMessage(addedMessageEntity);
      const timestampSpy = vi.spyOn(addedMessageEntity, 'timestamp');
      const updateTimestampServerSpy = vi.spyOn(conversation, 'updateTimestampServer');
      const updateTimestampsSpy = vi.spyOn(conversation, 'updateTimestamps');
      const checkMessageTimerSpy = vi.spyOn(conversationRepository(), 'checkMessageTimer');

      await sendPromise;

      expect(addedMessageEntity.status()).toBe(StatusType.DELIVERED);
      expect(timestampSpy).not.toHaveBeenCalled();
      expect(updateTimestampServerSpy).not.toHaveBeenCalled();
      expect(updateTimestampsSpy).not.toHaveBeenCalled();
      expect(checkMessageTimerSpy).not.toHaveBeenCalled();
      expect(unsubscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
    });

    it('removes the listener when sending is canceled', async () => {
      const [messageRepository, {clientState, propertiesRepository}] = await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      vi.spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage').mockResolvedValue({
        ...successPayload,
        state: MessageSendingState.CANCELED,
      });
      const conversation = generateConversation();

      await messageRepository.sendTextWithLinkPreview({conversation, textMessage: 'hello there', mentions: []});

      expect(unsubscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
    });

    it('removes the listener when the backend send fails', async () => {
      const [messageRepository, {clientState, core, eventRepository, propertiesRepository}] =
        await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockRejectedValue(new Error('backend send failed'));
      vi.spyOn(eventRepository, 'injectEvent').mockResolvedValue(undefined);
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      vi.spyOn(messageRepositoryPrivateMethods, 'updateMessageAsFailed').mockResolvedValue(undefined);
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const conversation = generateConversation();

      await messageRepository.sendTextWithLinkPreview({
        conversation,
        textMessage: 'hello there',
        mentions: [],
      });

      expect(unsubscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
    });

    it('removes the listener when sending throws', async () => {
      const [messageRepository, {clientState, propertiesRepository}] = await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const unsubscribeSpy = vi.spyOn(amplify, 'unsubscribe');
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const expectedError = new Error('injection failed');
      vi.spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage').mockRejectedValue(expectedError);
      const conversation = generateConversation();
      let actualError: unknown;

      try {
        await messageRepository.sendTextWithLinkPreview({conversation, textMessage: 'hello there', mentions: []});
      } catch (error: unknown) {
        actualError = error;
      }

      expect(actualError).toBe(expectedError);
      expect(unsubscribeSpy).toHaveBeenCalledWith(WebAppEvents.CONVERSATION.MESSAGE.ADDED, expect.any(Function));
    });

    it('ignores added messages from another conversation or with another message id', async () => {
      const [messageRepository, {clientState, propertiesRepository}] = await buildMessageRepository(translateForTest);
      clientState.currentClient = new ClientEntity(true, '', 'test-client-id');
      vi.spyOn(propertiesRepository, 'getPreference').mockReturnValue(false);
      const messageRepositoryPrivateMethods = messageRepository as unknown as MessageRepositoryPrivateMethodsForTest;
      const sendAndInjectMessageSpy = vi
        .spyOn(messageRepositoryPrivateMethods, 'sendAndInjectMessage')
        .mockResolvedValue(successPayload);
      const conversation = generateConversation();
      const otherConversation = generateConversation();
      const sendPromise = messageRepository.sendTextWithLinkPreview({
        conversation,
        textMessage: 'hello there',
        mentions: [],
      });

      await Promise.resolve();

      const sentTextMessage = sendAndInjectMessageSpy.mock.calls[0][0];
      const messageWithAnotherId = new Message(createUuid(), undefined, translateForTest);
      messageWithAnotherId.conversation_id = conversation.id;
      conversation.addMessage(messageWithAnotherId);
      const messageFromAnotherConversation = new Message(sentTextMessage.messageId, undefined, translateForTest);
      messageFromAnotherConversation.conversation_id = otherConversation.id;
      otherConversation.addMessage(messageFromAnotherConversation);

      await Promise.resolve();

      const sendStateBeforeMatchingMessage = await Promise.race([sendPromise, Promise.resolve('pending')]);
      expect(sendStateBeforeMatchingMessage).toBe('pending');

      const matchingMessageEntity = new Message(sentTextMessage.messageId, undefined, translateForTest);
      matchingMessageEntity.conversation_id = conversation.id;
      conversation.addMessage(matchingMessageEntity);

      await sendPromise;
    });
  });

  describe('deleteMessageForEveryone', () => {
    it('should not delete other users messages', async () => {
      const conversation = generateConversation(CONVERSATION_TYPE.REGULAR);
      const sender = new User('', '', translateForTest);
      sender.isMe = false;
      const msgToDelete = new Message(createUuid(), undefined, translateForTest);
      msgToDelete.user(sender);
      conversation.addMessage(msgToDelete);
      const [messageRepository, {core}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockReturnValue(
        Promise.resolve({id: createUuid(), state: MessageSendingState.OUTGOING_SENT, sentAt: new Date().toISOString()}),
      );

      await expect(messageRepository.deleteMessageForEveryone(conversation, msgToDelete)).rejects.toMatchObject({
        type: ConversationError.TYPE.WRONG_USER,
      });
      expect(getConversationServiceForTest(core).send).not.toHaveBeenCalled();
    });

    it('should send delete and deletes message for own messages', async () => {
      const conversation = generateConversation(CONVERSATION_TYPE.REGULAR);
      conversation.participating_user_ets.push(new User('user1', '', translateForTest));

      const messageToDelete = new Message(createUuid(), undefined, translateForTest);
      messageToDelete.user(selfUser);
      conversation.addMessage(messageToDelete);

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository.eventService, 'deleteEvent').mockResolvedValue(1);

      await messageRepository.deleteMessageForEveryone(conversation, messageToDelete);
      expect(getConversationServiceForTest(core).send).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({deleted: {messageId: messageToDelete.id}}),
          userIds: {'': {selfid: [], user1: []}},
        }),
      );
    });

    it('should send delete and deletes message for own pending/gray messages', async () => {
      const conversation = generateConversation(CONVERSATION_TYPE.REGULAR);
      conversation.participating_user_ets.push(new User('user1', '', translateForTest));

      const messageToDelete = new Message(createUuid(), undefined, translateForTest);
      messageToDelete.user(selfUser);
      messageToDelete.status(StatusType.SENDING);
      conversation.addMessage(messageToDelete);

      const [messageRepository, {core, eventRepository}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(eventRepository.eventService, 'deleteEvent').mockResolvedValue(1);
      vi.spyOn(messageRepository, 'deleteMessageById').mockResolvedValue(1);

      await messageRepository.deleteMessageForEveryone(conversation, messageToDelete);

      expect(messageRepository.deleteMessageById).toHaveBeenCalledWith(conversation, messageToDelete.id);
    });
  });

  describe('resetSession', () => {
    it('resets the session with another device', async () => {
      const [messageRepository, {cryptographyRepository, core}] = await buildMessageRepository(translateForTest);
      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(cryptographyRepository, 'getRemoteFingerprint').mockResolvedValue('first');
      vi.spyOn(cryptographyRepository, 'deleteSession').mockResolvedValue(undefined);
      const conversation = generateConversation();

      const userId = {domain: 'domain1', id: 'user1'};
      const clientId = 'client1';
      await messageRepository.resetSession(userId, clientId, conversation);
      expect(cryptographyRepository.deleteSession).toHaveBeenCalledWith(userId, clientId);
      expect(getConversationServiceForTest(core).send).toHaveBeenCalled();
    });

    it('unverifies device if fingerprint has changed', async () => {
      const [messageRepository, {cryptographyRepository, userRepository, core}] =
        await buildMessageRepository(translateForTest);
      const user = new User('', '', translateForTest);
      const clientId = 'client1';

      const device = new ClientEntity(false, 'domain', clientId);
      device.meta.isVerified(true);
      user.devices([device]);

      vi.spyOn(userRepository, 'findUserById').mockReturnValue(user);

      vi.spyOn(getConversationServiceForTest(core), 'send').mockResolvedValue(successPayload);
      vi.spyOn(cryptographyRepository, 'getRemoteFingerprint')
        .mockResolvedValueOnce('first')
        .mockResolvedValue('second');

      vi.spyOn(cryptographyRepository, 'deleteSession').mockResolvedValue(undefined);
      const conversation = generateConversation();

      const userId = {domain: 'domain1', id: 'user1'};
      expect(device.meta.isVerified()).toBe(true);
      await messageRepository.resetSession(userId, clientId, conversation);
      expect(device.meta.isVerified()).toBe(false);
      expect(cryptographyRepository.deleteSession).toHaveBeenCalledWith(userId, clientId);
      expect(getConversationServiceForTest(core).send).toHaveBeenCalled();
    });
  });

  describe('updateUserReactions', () => {
    it("should add reaction if it doesn't exist", async () => {
      const [messageRepository] = await buildMessageRepository(translateForTest);
      const userId = generateQualifiedId();
      const reactions: ReactionMap = [
        ['like', [userId]],
        ['love', [userId]],
        ['sad', [{id: 'user2', domain: ''}]],
        ['happy', [{id: 'user2', domain: ''}]],
      ];
      const reaction = 'cry';
      const expectedReactions = 'like,love,cry';
      const result = messageRepository.updateUserReactions(reactions, userId, reaction);
      expect(result).toEqual(expectedReactions);
    });

    it('should set the reaction for the user for the first time', async () => {
      const [messageRepository] = await buildMessageRepository(translateForTest);
      const userId = generateQualifiedId();
      const reactions: ReactionMap = [
        ['sad', [{id: 'user2', domain: ''}]],
        ['happy', [{id: 'user2', domain: ''}]],
      ];
      const reaction = 'like';
      const expectedReactions = 'like';
      const result = messageRepository.updateUserReactions(reactions, userId, reaction);
      expect(result).toEqual(expectedReactions);
    });

    it('should delete reaction if it exists', async () => {
      const [messageRepository] = await buildMessageRepository(translateForTest);
      const userId = generateQualifiedId();
      const reactions: ReactionMap = [
        ['like', [userId]],
        ['love', [userId]],
        ['haha', [userId]],
        ['sad', [{id: 'user2', domain: ''}]],
        ['happy', [{id: 'user2', domain: ''}]],
      ];
      const reaction = 'haha';
      const expectedReactions = 'like,love';
      const result = messageRepository.updateUserReactions(reactions, userId, reaction);
      expect(result).toEqual(expectedReactions);
    });

    it('should return an empty string if no reactions for a user', async () => {
      const [messageRepository] = await buildMessageRepository(translateForTest);
      const userId = generateQualifiedId();
      const reactions: ReactionMap = [['like', [userId]]];
      const reaction = 'like';
      const expectedReactions = '';
      const result = messageRepository.updateUserReactions(reactions, userId, reaction);
      expect(result).toEqual(expectedReactions);
    });
  });
});
