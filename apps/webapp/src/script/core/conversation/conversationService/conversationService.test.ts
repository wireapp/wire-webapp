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

import {nodePlatform} from '../../../apiClient/shims/node/platform';

import {createDeterministicClock, type DeterministicClock} from '@enormora/clock/deterministic-clock';
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {ClientClassification} from '../../../apiClient/client/clientClassification';
import {ClientType} from '../../../apiClient/client/clientType';
import {
  Conversation,
  CONVERSATION_CELLS_STATE,
  CONVERSATION_TYPE,
  MLSConversation,
} from '../../../apiClient/conversation/conversation';
import {MLSStaleMessageError, MLSGroupOutOfSyncError} from '../../../apiClient/conversation/conversationError';
import {Subconversation, SUBCONVERSATION_ID} from '../../../apiClient/conversation/subconversation';
import {
  CONVERSATION_EVENT,
  ConversationMLSMessageAddEvent,
  ConversationMLSWelcomeEvent,
} from '../../../apiClient/event/conversationEvent';
import {MEETING_EVENT, MeetingCreateEvent} from '../../../apiClient/event/meetingEvent';
import {BackendErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {noop} from 'noop-esm';
import {Result, task} from 'true-myth';
import {deleteDB as deleteIndexedDb, openDB as openIndexedDb} from 'idb';

import {APIClient} from '../../../apiClient/apiClient';
import {CoreCryptoError, MlsError, MlsError_Tags} from '@wireapp/core-crypto';
import {GenericMessage} from '@wireapp/protocol-messaging';

import {type AddUsersFailure, AddUsersFailureReasons} from './conversationService.types';
import {ConversationService} from './conversationService';
import {MessageSendingState} from '../message/message.types';
import {
  serializeAbortReason,
  UPLOAD_COMMIT_BUNDLE_ABORT_REASONS,
} from '../../messagingProtocols/mls/mlsService/coreCryptoMlsError';
import {MLSServiceEvents, MLSService} from '../../messagingProtocols/mls/mlsService/mlsService';
import {MlsBufferedMessageRecoveryRequiredError} from '../../messagingProtocols/mls/recovery/mlsBufferedMessageRecoveryRequiredError';
import {ProteusService} from '../../messagingProtocols/proteus/proteusService/proteusService';
import {CoreDatabase, deleteDB, openDB} from '../../storage/coreDb';
import * as PayloadHelper from '../../test/payloadHelper';
import * as MessageBuilder from '../message/messageBuilder';
import {SubconversationService} from '../subconversationService/subconversationService';
import {pauseMessageSending, resumeMessageSending} from '../message/messageSender';
import {createExecutingFireAndForgetInvokerForTest as createExecutingFireAndForgetInvokerForCoreTest} from '../../../commons/util/testUtils';

type ConversationServiceTestSetup = readonly [
  ConversationService,
  {
    readonly apiClient: APIClient;
    readonly mlsService: MLSService;
    readonly subconversationService: SubconversationService;
  },
];

type KeyMaterialFailureCallback = (payload: {error: unknown; groupId: string}) => Promise<void>;

const makeMlsMessageRejectedError = (reason: string): CoreCryptoError => {
  return CoreCryptoError.Mls.new({mlsError: MlsError.MessageRejected.new({reason})});
};

type ImageMessageFixture = {
  image: {data: Buffer<ArrayBuffer>; height: number; type: string; width: number};
  asset: {
    cipherText: Buffer<ArrayBuffer>;
    key: string;
    keyBytes: Buffer<ArrayBuffer>;
    sha256: Buffer<ArrayBuffer>;
    token: string;
    domain: string;
  };
};

const createMLSMessageAddEventMock = (
  conversationId: QualifiedId,
  subconversationId?: SUBCONVERSATION_ID,
): ConversationMLSMessageAddEvent => {
  return {
    data: '',
    conversation: conversationId.id,
    qualified_conversation: conversationId,
    from: '',
    senderClientId: '',
    type: CONVERSATION_EVENT.MLS_MESSAGE_ADD,
    time: '2023-08-21T06:47:43.387Z',
    subconv: subconversationId,
  };
};

const createMLSWelcomeMessageEventMock = (conversationId: QualifiedId): ConversationMLSWelcomeEvent => {
  return {
    data: '',
    conversation: conversationId.id,
    qualified_conversation: conversationId,
    from: '',
    type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
    time: '2023-08-21T06:47:43.387Z',
  };
};

const mockedProteusSendMessage = vi.fn<ProteusService['sendMessage']>();

const mockedProteusService = {
  encryptGenericMessage: () => {
    return Promise.resolve();
  },
  sendMessage: mockedProteusSendMessage,
} as unknown as ProteusService;

const apiClients: APIClient[] = [];
const openedCoreDatabases: CoreDatabase[] = [];

async function flushRecoveryMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function advanceRecoveryClock(clock: DeterministicClock, delayMilliseconds: number): Promise<void> {
  clock.advanceByMilliseconds(delayMilliseconds);
  await flushRecoveryMicrotasks();
}

describe('ConversationService', () => {
  afterEach(async () => {
    apiClients.forEach(client => {
      client.dispose();
    });
    apiClients.length = 0;

    for (const database of openedCoreDatabases) {
      database.close();
      await deleteDB(database);
    }
    openedCoreDatabases.length = 0;
  });

  async function buildConversationService(
    coreDatabase?: CoreDatabase,
    recoveryClock?: DeterministicClock,
  ): Promise<ConversationServiceTestSetup> {
    const client = new APIClient({
      platform: nodePlatform,
      urls: APIClient.BACKEND.STAGING,
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
    });
    apiClients.push(client);
    vi.spyOn(client.api.conversation, 'postMlsMessage').mockReturnValue(
      Promise.resolve({
        events: [],
        time: new Date().toISOString(),
      }),
    );

    vi.spyOn(client.api.user, 'postListClients').mockReturnValue(
      Promise.resolve({
        qualified_user_map: {
          'test-domain': {
            'test-id-1': [{class: ClientClassification.DESKTOP, id: 'test-client-id-1-user-1'}],
            'test-id-2': [
              {class: ClientClassification.DESKTOP, id: 'test-client-id-1-user-2'},
              {class: ClientClassification.PHONE, id: 'test-client-id-2-user-2'},
            ],
          },
        },
      }),
    );

    vi.spyOn(client.api.user, 'getUserSupportedProtocols').mockReturnValue(
      Promise.resolve([CONVERSATION_PROTOCOL.MLS, CONVERSATION_PROTOCOL.PROTEUS]),
    );

    client.context = {
      clientType: ClientType.NONE,
      userId: PayloadHelper.getUUID(),
      clientId: PayloadHelper.getUUID(),
    };

    const mockedMLSService = {
      on: vi.fn(),
      encryptMessage: noop,
      commitPendingProposals: () => {
        return Promise.resolve();
      },
      getEpoch: () => {
        return Promise.resolve();
      },
      getSafeEpoch: vi.fn(),
      joinByExternalCommit: vi.fn(),
      registerConversation: vi.fn(),
      register1to1Conversation: vi.fn(),
      wipeConversation: vi.fn(),
      handleMLSMessageAddEvent: vi.fn(),
      clearBufferedMessageRecoveryTracking: vi.fn(),
      conversationExists: vi.fn(),
      isConversationEstablished: vi.fn(),
      tryEstablishingMLSGroup: vi.fn(),
      getClientIdsInGroup: vi.fn(),
      getKeyPackagesPayload: vi.fn(),
      addUsersToExistingConversation: vi.fn(),
      updateKeyingMaterialForConversation: vi.fn(),
      removeClientsFromConversation: vi.fn(),
      resetKeyMaterialRenewal: vi.fn(),
      handleMLSWelcomeMessageEvent: vi.fn(),
    } as unknown as MLSService;

    const mockedDb = coreDatabase ?? (await openDB('core-test-db'));
    if (coreDatabase === undefined) {
      openedCoreDatabases.push(mockedDb);
    }

    const groupIdFromConversationId = vi.fn(async () => {
      return 'groupId';
    });

    const mockedSubconversationService = {
      joinConferenceSubconversation: vi.fn(),
    } as unknown as SubconversationService;

    const conversationService = new ConversationService(
      client,
      mockedProteusService,
      mockedDb,
      groupIdFromConversationId,
      mockedSubconversationService,
      () => {
        return Promise.resolve(true);
      },
      mockedMLSService,
      undefined,
      recoveryClock,
    );

    vi.spyOn(conversationService, 'joinByExternalCommit');
    vi.spyOn(conversationService, 'emit');

    return [
      conversationService,
      {apiClient: client, mlsService: mockedMLSService, subconversationService: mockedSubconversationService},
    ] as const;
  }

  describe('"send PROTEUS"', () => {
    beforeEach(() => {
      resumeMessageSending();
    });

    afterEach(() => {
      pauseMessageSending();
    });
    const messages: {type: string; message: GenericMessage}[] = [
      {type: 'text', message: MessageBuilder.buildTextMessage({text: 'test'})},
      {
        type: 'confirmation',
        message: MessageBuilder.buildConfirmationMessage({type: 1, firstMessageId: PayloadHelper.getUUID()}),
      },
      {type: 'ping', message: MessageBuilder.buildPingMessage({hotKnock: false})},
    ];
    messages.forEach(({type, message}) => {
      it(`calls callbacks when sending '${type}' message is successful`, async () => {
        const [conversationService] = await buildConversationService();
        const sentTime = new Date().toISOString();

        mockedProteusSendMessage.mockResolvedValue({
          id: message.messageId,
          sentAt: sentTime,
          state: MessageSendingState.OUTGOING_SENT,
        });
        const promise = conversationService.send({
          protocol: CONVERSATION_PROTOCOL.PROTEUS,
          conversationId: {id: 'conv1', domain: ''},
          payload: message,
        });

        const result = await promise;
        expect(result.sentAt).toBe(sentTime);
      });
    });
  });

  describe('removeUsersFromMLSConversation', () => {
    it('recovers and retries when stale-message occurs during remove users commit upload', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'groupId-stale-remove';
      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'staging.zinfra.io'};
      const qualifiedUserIds: QualifiedId[] = [
        {id: 'test-id-1', domain: 'test-domain'},
        {id: 'test-id-2', domain: 'test-domain'},
      ];

      const staleMessageError = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      );

      // First removal attempt fails with stale, second succeeds
      vi.spyOn(mlsService, 'removeClientsFromConversation')
        .mockRejectedValueOnce(staleMessageError)
        .mockResolvedValueOnce(undefined as any);

      const remoteEpoch = 6;
      const localEpoch = 5n;
      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValue({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.removeUsersFromMLSConversation({
        groupId: mockGroupId,
        conversationId: mockConversationId,
        qualifiedUserIds,
      });

      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mockConversationId);
      expect(mlsService.removeClientsFromConversation).toHaveBeenCalledTimes(2);
      expect(mlsService.resetKeyMaterialRenewal).toHaveBeenCalledWith(mockGroupId);
    });
  });

  describe('joinByExternalCommit', () => {
    it('retries join when stale-message occurs during external commit join', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const conversationId = {id: 'conv-join-stale', domain: 'staging.zinfra.io'};

      const staleMessageError = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      );

      vi.spyOn(mlsService, 'joinByExternalCommit')
        .mockRejectedValueOnce(staleMessageError)
        .mockResolvedValueOnce(undefined as any);

      const remoteEpoch = 10;
      const localEpoch = 9n;
      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));
      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: conversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: 'gid-join-stale',
      } as unknown as Conversation);

      await conversationService.joinByExternalCommit(conversationId);

      expect(mlsService.joinByExternalCommit).toHaveBeenCalledTimes(2);
    });
  });

  describe('"send MLS"', () => {
    beforeEach(() => {
      resumeMessageSending();
    });

    afterEach(() => {
      pauseMessageSending();
    });
    const groupId = PayloadHelper.getUUID();
    const messages = [
      {type: 'text', message: MessageBuilder.buildTextMessage({text: 'test'})},
      {
        type: 'confirmation',
        message: MessageBuilder.buildConfirmationMessage({type: 1, firstMessageId: PayloadHelper.getUUID()}),
      },
      {type: 'ping', message: MessageBuilder.buildPingMessage({hotKnock: false})},
      {type: 'image', message: MessageBuilder.buildImageMessage(generateImage())},
    ];
    messages.forEach(({type, message}) => {
      it(`calls callbacks when sending '${type}' message is starting and successful`, async () => {
        const [conversationService] = await buildConversationService();
        const promise = conversationService.send({
          protocol: CONVERSATION_PROTOCOL.MLS,
          groupId,
          payload: message,
          conversationId: {id: '', domain: ''},
        });

        const result = await promise;
        expect(result.state).toBe(MessageSendingState.OUTGOING_SENT);
      });
    });

    it('rejoins a MLS group when stale-message error occurs during commit bundle upload', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'AAEAAH87aajaQ011i+rNLmwpy0sAZGl5YS53aXJlamxpbms=';
      const mockConversationId = {id: 'mockConversationId', domain: 'staging.zinfra.io'};
      const mockedMessage = MessageBuilder.buildTextMessage({text: 'test'});

      const staleMessageError = new MLSStaleMessageError('', BackendErrorLabel.MLS_STALE_MESSAGE, HTTP_STATUS.CONFLICT);

      // First attempt to upload commit bundle fails with stale-message, second attempt succeeds
      vi.spyOn(mlsService, 'commitPendingProposals')
        .mockRejectedValueOnce(staleMessageError)
        .mockResolvedValueOnce(undefined as unknown as void);

      const remoteEpoch = 5;
      const localEpoch = 4n;

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.send({
        protocol: CONVERSATION_PROTOCOL.MLS,
        groupId: mockGroupId,
        payload: mockedMessage,
        conversationId: mockConversationId,
      });

      // Recovery via external commit should have been triggered
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mockConversationId);
      expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {
        conversationId: mockConversationId,
      });

      // Because the failure happened before posting the message, postMlsMessage should be called only once (after recovery)
      expect(apiClient.api.conversation.postMlsMessage).toHaveBeenCalledTimes(1);
      // commitPendingProposals is called twice: first fails, second succeeds
      expect(mlsService.commitPendingProposals).toHaveBeenCalledTimes(2);
    });

    it('rejoins a MLS group when failed encrypting MLS message', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'AAEAAH87aajaQ011i+rNLmwpy0sAZGl5YS53aXJlamxpbms=';
      const mockConversationId = {id: 'mockConversationId', domain: 'staging.zinfra.io'};
      const mockedMessage = MessageBuilder.buildTextMessage({text: 'test'});

      const staleMessageError = new MLSStaleMessageError('', BackendErrorLabel.MLS_STALE_MESSAGE, HTTP_STATUS.CONFLICT);

      vi.spyOn(apiClient.api.conversation, 'postMlsMessage').mockRejectedValueOnce(staleMessageError);

      const remoteEpoch = 5;
      const localEpoch = 4n;

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.send({
        protocol: CONVERSATION_PROTOCOL.MLS,
        groupId: mockGroupId,
        payload: mockedMessage,
        conversationId: mockConversationId,
      });

      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mockConversationId);
      expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {
        conversationId: mockConversationId,
      });
      expect(apiClient.api.conversation.postMlsMessage).toHaveBeenCalledTimes(2);
    });

    it('adds missing users to MLS group and retries when group is out of sync during send', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const mockGroupId = 'AAEAAH87aajaQ011i+rNLmwpy0sAZGl5YS53aXJlamxpbms=';
      const mockConversationId = {id: 'mockConversationId', domain: 'staging.zinfra.io'};
      const mockedMessage = MessageBuilder.buildTextMessage({text: 'test'});

      const missingUsers: QualifiedId[] = [
        {id: 'user-1', domain: 'staging.zinfra.io'},
        {id: 'user-2', domain: 'staging.zinfra.io'},
      ];

      const outOfSyncError = new MLSGroupOutOfSyncError(
        HTTP_STATUS.CONFLICT,
        missingUsers,
        BackendErrorLabel.MLS_GROUP_OUT_OF_SYNC,
      );

      // First send fails with out-of-sync, second succeeds via default mock
      vi.spyOn(apiClient.api.conversation, 'postMlsMessage').mockRejectedValueOnce(outOfSyncError);

      const addUsersSpy = vi
        .spyOn(conversationService as any, 'performAddUsersToMLSConversationAPI')
        .mockResolvedValueOnce({conversation: {members: {others: []}}} as any);

      await conversationService.send({
        protocol: CONVERSATION_PROTOCOL.MLS,
        groupId: mockGroupId,
        payload: mockedMessage,
        conversationId: mockConversationId,
      });

      expect(addUsersSpy).toHaveBeenCalledWith({
        groupId: mockGroupId,
        conversationId: mockConversationId,
        qualifiedUsers: missingUsers,
      });
      expect(apiClient.api.conversation.postMlsMessage).toHaveBeenCalledTimes(2);
    });
  });

  describe('handleConversationsEpochMismatch', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    const createConversation = (epoch: number, conversationId?: string): Conversation => {
      return {
        group_id: 'group-id',
        qualified_id: {id: conversationId || 'conversation-id', domain: 'staging.zinfra.io'},
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch,
      } as Conversation;
    };

    it('re-joins multiple not-established conversations', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const remoteEpoch = 1;

      const mlsConversation1 = createConversation(remoteEpoch, 'conversation1');
      const mlsConversation2 = createConversation(remoteEpoch, 'conversation2');

      const mockedDBResponse: Conversation[] = [mlsConversation1, mlsConversation2];
      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({found: mockedDBResponse});

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.err("Couldn't find conversation")));

      await conversationService.handleConversationsEpochMismatch();
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mlsConversation1.qualified_id);
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mlsConversation2.qualified_id);
    });

    it('re-joins multiple conversations when mismatches detected', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mlsConversation1 = createConversation(1, 'conversation1');
      const mlsConversation2 = createConversation(1, 'conversation2');

      const mockedDBResponse: Conversation[] = [mlsConversation1, mlsConversation2];
      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({found: mockedDBResponse});

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(2n)));

      await conversationService.handleConversationsEpochMismatch();
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mlsConversation1.qualified_id);
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mlsConversation2.qualified_id);
    });

    it("does not re-join when there's no mismatch", async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mlsConversation = createConversation(1);

      const mockedDBResponse: Conversation[] = [mlsConversation];
      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({found: mockedDBResponse});

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(1n)));

      await conversationService.handleConversationsEpochMismatch();
      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
    });
  });

  describe('establishMLS1to1Conversation', () => {
    it('only returns a conversation if a group is already established on backend and locally', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockConversationId = {id: 'mock-conversation-id', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const selfUser = {user: {id: 'self-user-id', domain: 'staging.zinfra.io'}, client: 'self-user-client-id'};
      const otherUserId = {id: 'other-user-id', domain: 'staging.zinfra.io'};

      const remoteEpoch = 1;

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);
      vi.spyOn(mlsService, 'isConversationEstablished').mockResolvedValueOnce(true);

      await conversationService.establishMLS1to1Conversation(mockGroupId, selfUser, otherUserId);

      expect(mlsService.registerConversation).not.toHaveBeenCalled();

      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
    });

    it('joins with an external commit if a group is already established on backend but not established locally', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockConversationId = {id: 'mock-conversation-id', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const selfUser = {user: {id: 'self-user-id', domain: 'staging.zinfra.io'}, client: 'self-user-client-id'};
      const otherUserId = {id: 'other-user-id', domain: 'staging.zinfra.io'};

      const remoteEpoch = 1;
      const updatedEpoch = 2;

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      // The 2nd request we make after joining the conversation with external commit
      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: updatedEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      vi.spyOn(mlsService, 'isConversationEstablished').mockResolvedValueOnce(false);
      vi.spyOn(mlsService, 'joinByExternalCommit');

      const establishedConversation = await conversationService.establishMLS1to1Conversation(
        mockGroupId,
        selfUser,
        otherUserId,
      );

      expect(mlsService.registerConversation).not.toHaveBeenCalled();
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mockConversationId);
      expect(establishedConversation.epoch).toEqual(updatedEpoch);
    });

    it('wipes the conversation and registers it if a group is not yet established on backend', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockConversationId = {id: 'mock-conversation-id', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const selfUser = {user: {id: 'self-user-id', domain: 'staging.zinfra.io'}, client: 'self-user-client-id'};
      const otherUserId = {id: 'other-user-id', domain: 'staging.zinfra.io'};

      const remoteEpoch = 0;
      const updatedEpoch = 1;

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      // The 2nd request we make after successfully registering a group
      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: updatedEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      vi.spyOn(mlsService, 'wipeConversation');

      const establishedConversation = await conversationService.establishMLS1to1Conversation(
        mockGroupId,
        selfUser,
        otherUserId,
      );

      expect(mlsService.wipeConversation).toHaveBeenCalledWith(mockGroupId);
      expect(mlsService.register1to1Conversation).toHaveBeenCalledTimes(1);
      expect(mlsService.register1to1Conversation).toHaveBeenCalledWith(mockGroupId, otherUserId, selfUser, undefined);
      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
      expect(establishedConversation.epoch).toEqual(updatedEpoch);
    });

    it('retries to register the conversation after it has failed for the first time', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockConversationId = {id: 'mock-conversation-id', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const selfUser = {user: {id: 'self-user-id', domain: 'staging.zinfra.io'}, client: 'self-user-client-id'};
      const otherUserId = {id: 'other-user-id', domain: 'staging.zinfra.io'};

      const remoteEpoch = 0;
      const updatedEpoch = 1;

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      // The 2nd request we make when retrying to register the conversation
      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      // The 3rd request we make after successfully registering a group
      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: updatedEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      vi.spyOn(mlsService, 'register1to1Conversation').mockRejectedValueOnce(undefined);
      vi.spyOn(mlsService, 'wipeConversation');

      const establishedConversation = await conversationService.establishMLS1to1Conversation(
        mockGroupId,
        selfUser,
        otherUserId,
      );

      expect(mlsService.wipeConversation).toHaveBeenCalledWith(mockGroupId);
      expect(mlsService.register1to1Conversation).toHaveBeenCalledTimes(2);
      expect(mlsService.register1to1Conversation).toHaveBeenCalledWith(mockGroupId, otherUserId, selfUser, undefined);
      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
      expect(establishedConversation.epoch).toEqual(updatedEpoch);
    });

    it('allows establishing cross-domain MLS 1:1 conversations', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockConversationId = {id: 'mock-conversation-id', domain: 'remote.wire.com'};
      const mockGroupId = 'mock-group-id';

      const selfUser = {user: {id: 'self-user-id', domain: 'local.wire.com'}, client: 'self-user-client-id'};
      const otherUserId = {id: 'other-user-id', domain: 'remote.wire.com'};

      const remoteEpoch = 0;
      const updatedEpoch = 1;

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      vi.spyOn(apiClient.api.conversation, 'getMLS1to1Conversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: updatedEpoch,
        group_id: mockGroupId,
      } as unknown as MLSConversation);

      vi.spyOn(mlsService, 'wipeConversation');

      const establishedConversation = await conversationService.establishMLS1to1Conversation(
        mockGroupId,
        selfUser,
        otherUserId,
      );

      expect(mlsService.register1to1Conversation).toHaveBeenCalledTimes(1);
      expect(mlsService.register1to1Conversation).toHaveBeenCalledWith(mockGroupId, otherUserId, selfUser, undefined);
      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
      expect(establishedConversation.epoch).toEqual(updatedEpoch);
    });
  });

  describe('establishMLSGroupConversation recovery', () => {
    it.each([true, false])(
      'resumes establishment after external rejoin (missing clients: %s)',
      async hasMissingClients => {
        const recoveryClock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
        const [conversationService, {apiClient, mlsService}] = await buildConversationService(undefined, recoveryClock);
        const groupId = 'group-establish-recovery';
        const conversationId = {id: 'conversation-establish-recovery', domain: 'staging.zinfra.io'};
        const selfUser = {id: 'self-user', domain: conversationId.domain};
        const otherUser = {id: 'other-user', domain: conversationId.domain};
        const selfClientId = 'self-client';
        const missingReferences = makeMlsMessageRejectedError(
          serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_COMMIT_MISSING_REFERENCES}),
        );
        let localGroupExists = false;
        vi.spyOn(mlsService, 'conversationExists').mockImplementation(async () => {
          return localGroupExists;
        });
        const register = vi.spyOn(mlsService, 'registerConversation').mockImplementation(async () => {
          if (localGroupExists) {
            throw CoreCryptoError.Mls.new({
              mlsError: MlsError.ConversationAlreadyExists.new({conversationId: new Uint8Array([1])}),
            });
          }
          // Rejected registration rolls back its transaction, so no local group remains.
          throw missingReferences;
        });
        const groupInfo = new Uint8Array([2]);
        vi.spyOn(apiClient.api.conversation, 'getGroupInfo').mockResolvedValue(groupInfo);
        const rejoin = vi.spyOn(mlsService, 'joinByExternalCommit').mockImplementation(async getGroupInfo => {
          expect(register).toHaveBeenCalledTimes(4);
          expect(await getGroupInfo()).toBe(groupInfo);
          localGroupExists = true;
        });
        const existingClients = ['self-user:self-client@staging.zinfra.io'];
        vi.spyOn(mlsService, 'getClientIdsInGroup').mockResolvedValue(existingClients);
        const keyPackages = hasMissingClients ? [new Uint8Array([3])] : [];
        const failedToAdd: AddUsersFailure[] = [
          {reason: AddUsersFailureReasons.KEY_PACKAGE_CLAIM_FAILED, users: [otherUser]},
        ];
        vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValue({keyPackages, failures: failedToAdd});
        let membershipUpdated = false;
        vi.spyOn(mlsService, 'addUsersToExistingConversation').mockImplementation(async () => {
          expect(localGroupExists).toBe(true);
          membershipUpdated = true;
        });
        const joinedConversation = {
          qualified_id: conversationId,
          group_id: groupId,
          protocol: CONVERSATION_PROTOCOL.MLS,
          epoch: 1,
        } as Conversation;
        const updatedConversation = {...joinedConversation, epoch: 2};
        vi.spyOn(apiClient.api.conversation, 'getConversation').mockImplementation(async () => {
          return membershipUpdated ? updatedConversation : joinedConversation;
        });

        const result = (async () => {
          try {
            const response = await conversationService.establishMLSGroupConversation(
              groupId,
              [otherUser],
              selfUser,
              selfClientId,
              conversationId,
            );
            return {response};
          } catch (error: unknown) {
            return {error};
          }
        })();

        await flushRecoveryMicrotasks();
        await advanceRecoveryClock(recoveryClock, 1_000);
        await advanceRecoveryClock(recoveryClock, 2_000);
        await advanceRecoveryClock(recoveryClock, 4_000);

        expect(await result).toEqual({
          response: {
            conversation: hasMissingClients ? updatedConversation : joinedConversation,
            failedToAdd,
          },
        });

        expect(register).toHaveBeenCalledTimes(4);
        expect(rejoin).toHaveBeenCalledTimes(1);
        expect(mlsService.getClientIdsInGroup).toHaveBeenCalledWith(groupId);
        expect(mlsService.getKeyPackagesPayload).toHaveBeenCalledWith(
          [otherUser, {...selfUser, skipOwnClientId: selfClientId}],
          existingClients,
        );
        expect(mlsService.addUsersToExistingConversation).toHaveBeenCalledTimes(hasMissingClients ? 1 : 0);
        if (hasMissingClients) {
          expect(mlsService.addUsersToExistingConversation).toHaveBeenCalledWith(groupId, keyPackages);
        }
        expect(mlsService.updateKeyingMaterialForConversation).not.toHaveBeenCalled();
      },
    );
  });

  describe('domain mismatch guards', () => {
    it('throws when establishing MLS group conversation with mismatched self and conversation domains', async () => {
      const [conversationService, {mlsService}] = await buildConversationService();

      const groupId = 'group-domain-mismatch-establish';
      const selfUserId = {id: 'self-user-id', domain: 'local.wire.com'};
      const conversationQualifiedId = {id: PayloadHelper.getUUID(), domain: 'staging.zinfra.io'};

      await expect(
        conversationService.establishMLSGroupConversation(
          groupId,
          [],
          selfUserId,
          'self-client-id',
          conversationQualifiedId,
        ),
      ).rejects.toThrow('does not match conversation domain');

      expect(mlsService.registerConversation).not.toHaveBeenCalled();
    });

    it('throws when resetting MLS conversation if self user domain mismatches conversation domain', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const conversationId = {id: PayloadHelper.getUUID(), domain: 'staging.zinfra.io'};
      vi.spyOn(apiClient, 'domain', 'get').mockReturnValue('staging.zinfra.io');

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: {id: conversationId.id, domain: 'local.wire.com'},
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 1,
        group_id: 'group-domain-mismatch-reset',
      } as unknown as Conversation);

      const resetSpy = vi.spyOn(apiClient.api.conversation, 'resetMLSConversation');

      await expect((conversationService as any).resetMLSConversation(conversationId)).rejects.toThrow(
        'does not match conversation domain',
      );

      expect(resetSpy).not.toHaveBeenCalled();
    });
  });

  describe('handleEvent', () => {
    it('passes through meeting events without a conversation id', async () => {
      const getFromDatabase = vi.fn();
      const coreDatabase = {get: getFromDatabase} as unknown as CoreDatabase;
      const [conversationService] = await buildConversationService(coreDatabase);
      const meetingEvent: MeetingCreateEvent = {
        type: MEETING_EVENT.CREATE,
        time: '2026-07-27T12:00:00.000Z',
        qualified_id: {id: 'meeting-id', domain: 'example.com'},
      };

      const result = await conversationService.handleEvent(meetingEvent);

      expect(result).toEqual({status: 'unhandled'});
      expect(getFromDatabase).not.toHaveBeenCalled();
    });

    it('rejoins a MLS conversation if epoch mismatch detected when decrypting mls message', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const mockMLSMessageAddEvent = createMLSMessageAddEventMock(conversationId);

      const wrongEpochError = CoreCryptoError.Mls.new({mlsError: MlsError.WrongEpoch.new()});

      vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(wrongEpochError);

      const remoteEpoch = 5;
      const localEpoch = 4n;

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: conversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.handleEvent(mockMLSMessageAddEvent);

      await new Promise(resolve => {
        return setImmediate(resolve);
      });

      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(conversationId);
      expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {conversationId});
    });

    it('defers MLS epoch recovery during notification replay and runs recovery after LIVE', async () => {
      const client = new APIClient({
        platform: nodePlatform,
        urls: APIClient.BACKEND.STAGING,
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForCoreTest(),
      });
      apiClients.push(client);
      vi.spyOn(client.api.conversation, 'postMlsMessage').mockResolvedValue({
        events: [],
        time: new Date().toISOString(),
      });
      vi.spyOn(client.api.user, 'postListClients').mockResolvedValue({
        qualified_user_map: {},
      });
      vi.spyOn(client.api.user, 'getUserSupportedProtocols').mockResolvedValue([
        CONVERSATION_PROTOCOL.MLS,
        CONVERSATION_PROTOCOL.PROTEUS,
      ]);
      client.context = {
        clientType: ClientType.NONE,
        userId: PayloadHelper.getUUID(),
        clientId: PayloadHelper.getUUID(),
      };

      const mockedMLSService = {
        on: vi.fn(),
        handleMLSMessageAddEvent: vi.fn(),
        getSafeEpoch: vi.fn(),
        joinByExternalCommit: vi.fn(),
      };

      const mockedDb = {
        get: vi.fn().mockResolvedValue(undefined),
      } as unknown as CoreDatabase;

      let isConnectionLive = false;

      const conversationService = new ConversationService(
        client,
        {} as ProteusService,
        mockedDb,
        async () => {
          return 'mock-group-id';
        },
        {joinConferenceSubconversation: vi.fn()} as unknown as SubconversationService,
        () => {
          return Promise.resolve(true);
        },
        mockedMLSService as unknown as MLSService,
        () => {
          return isConnectionLive;
        },
      );

      vi.spyOn(conversationService, 'joinByExternalCommit');
      vi.spyOn(conversationService, 'emit');

      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};
      const mockMLSMessageAddEvent = createMLSMessageAddEventMock(conversationId);

      const wrongEpochError = CoreCryptoError.Mls.new({mlsError: MlsError.WrongEpoch.new()});

      vi.spyOn(mockedMLSService, 'handleMLSMessageAddEvent').mockRejectedValue(wrongEpochError);

      vi.spyOn(mockedMLSService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(4)));

      vi.spyOn(client.api.conversation, 'getConversation').mockResolvedValue({
        qualified_id: conversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 5,
        group_id: 'mock-group-id',
      } as unknown as Conversation);

      await conversationService.handleEvent(mockMLSMessageAddEvent);

      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
      expect(conversationService.emit).not.toHaveBeenCalledWith('MLSConversationRecovered', {conversationId});

      isConnectionLive = true;
      await conversationService.runDeferredEpochRecovery();

      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(conversationId);
      expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {conversationId});
    });

    describe('when MLS messages have been buffered for too long', () => {
      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';
      const createBufferedRecoveryError = (): MlsBufferedMessageRecoveryRequiredError => {
        return new MlsBufferedMessageRecoveryRequiredError(
          mockGroupId,
          MlsError_Tags.BufferedFutureMessage,
          CoreCryptoError.Mls.new({mlsError: MlsError.BufferedFutureMessage.new()}),
        );
      };

      it('rejoins the conversation on epoch mismatch and restarts buffered message tracking', async () => {
        const [conversationService, {apiClient, mlsService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(4n)));
        vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
          qualified_id: conversationId,
          protocol: CONVERSATION_PROTOCOL.MLS,
          epoch: 5,
          group_id: mockGroupId,
        } as unknown as Conversation);

        const result = await conversationService.handleEvent(createMLSMessageAddEventMock(conversationId));

        expect(result).toEqual({status: 'handled', payload: []});
        expect(mlsService.handleMLSMessageAddEvent).toHaveBeenCalledTimes(1);
        expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(conversationId);
        expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {conversationId});
        expect(mlsService.clearBufferedMessageRecoveryTracking).toHaveBeenCalledWith(mockGroupId);
      });

      it('does not rejoin when the epoch matches the backend and restarts buffered message tracking', async () => {
        const [conversationService, {apiClient, mlsService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(5n)));
        vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
          qualified_id: conversationId,
          protocol: CONVERSATION_PROTOCOL.MLS,
          epoch: 5,
          group_id: mockGroupId,
        } as unknown as Conversation);

        await conversationService.handleEvent(createMLSMessageAddEventMock(conversationId));

        expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
        expect(mlsService.clearBufferedMessageRecoveryTracking).toHaveBeenCalledWith(mockGroupId);
      });

      it('keeps buffered message tracking when the recovery fails so it is retried', async () => {
        const [conversationService, {apiClient, mlsService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(apiClient.api.conversation, 'getConversation').mockRejectedValueOnce(new Error('network error'));

        const result = await conversationService.handleEvent(createMLSMessageAddEventMock(conversationId));

        expect(result).toEqual({status: 'handled', payload: []});
        expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
        expect(mlsService.clearBufferedMessageRecoveryTracking).not.toHaveBeenCalled();
      });

      it('keeps buffered message tracking when rejoining the conversation fails so it is retried', async () => {
        const [conversationService, {apiClient, mlsService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(4n)));
        vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
          qualified_id: conversationId,
          protocol: CONVERSATION_PROTOCOL.MLS,
          epoch: 5,
          group_id: mockGroupId,
        } as unknown as Conversation);
        vi.spyOn(conversationService, 'joinByExternalCommit').mockRejectedValueOnce(new Error('join failed'));

        const result = await conversationService.handleEvent(createMLSMessageAddEventMock(conversationId));

        expect(result).toEqual({status: 'handled', payload: []});
        expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(conversationId);
        expect(conversationService.emit).not.toHaveBeenCalledWith('MLSConversationRecovered', {conversationId});
        expect(mlsService.clearBufferedMessageRecoveryTracking).not.toHaveBeenCalled();
      });

      it('keeps buffered message tracking when rejoining the subconversation fails so it is retried', async () => {
        const [conversationService, {apiClient, mlsService, subconversationService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(4n)));
        vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce({
          epoch: 5,
          group_id: mockGroupId,
          parent_qualified_id: conversationId,
          subconv_id: SUBCONVERSATION_ID.CONFERENCE,
        } as unknown as Subconversation);
        vi.spyOn(subconversationService, 'joinConferenceSubconversation').mockRejectedValueOnce(
          new Error('join failed'),
        );

        await conversationService.handleEvent(
          createMLSMessageAddEventMock(conversationId, SUBCONVERSATION_ID.CONFERENCE),
        );

        expect(subconversationService.joinConferenceSubconversation).toHaveBeenCalled();
        expect(mlsService.clearBufferedMessageRecoveryTracking).not.toHaveBeenCalled();
      });

      it('verifies the subconversation epoch for buffered subconversation messages', async () => {
        const [conversationService, {apiClient, mlsService, subconversationService}] = await buildConversationService();
        vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(createBufferedRecoveryError());
        vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(4n)));
        vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce({
          epoch: 5,
          group_id: mockGroupId,
          parent_qualified_id: conversationId,
          subconv_id: SUBCONVERSATION_ID.CONFERENCE,
        } as unknown as Subconversation);

        await conversationService.handleEvent(
          createMLSMessageAddEventMock(conversationId, SUBCONVERSATION_ID.CONFERENCE),
        );

        expect(subconversationService.joinConferenceSubconversation).toHaveBeenCalledWith(conversationId, 'groupId');
        expect(mlsService.clearBufferedMessageRecoveryTracking).toHaveBeenCalledWith(mockGroupId);
      });
    });

    it('rejoins a conference subconversation if epoch mismatch detected when decrypting mls message', async () => {
      const [conversationService, {apiClient, mlsService, subconversationService}] = await buildConversationService();
      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};
      const mockGroupId = 'mock-group-id';

      const mockMLSMessageAddEvent = createMLSMessageAddEventMock(conversationId, SUBCONVERSATION_ID.CONFERENCE);

      const wrongEpochError = CoreCryptoError.Mls.new({mlsError: MlsError.WrongEpoch.new()});

      vi.spyOn(mlsService, 'handleMLSMessageAddEvent').mockRejectedValueOnce(wrongEpochError);

      const remoteEpoch = 5;
      const localEpoch = 4n;

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      const mockedSubconversationResponse = {
        epoch: remoteEpoch,
        group_id: mockGroupId,
        parent_qualified_id: conversationId,
        subconv_id: SUBCONVERSATION_ID.CONFERENCE,
      } as unknown as Subconversation;

      vi.spyOn(apiClient.api.conversation, 'getSubconversation').mockResolvedValueOnce(mockedSubconversationResponse);

      await conversationService.handleEvent(mockMLSMessageAddEvent);

      await new Promise(resolve => {
        return setImmediate(resolve);
      });

      expect(conversationService.joinByExternalCommit).not.toHaveBeenCalled();
      expect(subconversationService.joinConferenceSubconversation).toHaveBeenCalledWith(conversationId, 'groupId');
    });

    it('joins a MLS conversation if it was sent an orphan welcome message', async () => {
      const [conversationService, {mlsService}] = await buildConversationService();
      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};

      const mockMLSWelcomeMessageEvent = createMLSWelcomeMessageEventMock(conversationId);

      const orphanWelcomeMessageError = CoreCryptoError.Mls.new({mlsError: MlsError.OrphanWelcome.new()});

      vi.spyOn(mlsService, 'handleMLSWelcomeMessageEvent').mockRejectedValueOnce(orphanWelcomeMessageError);

      // Ensure welcome processing is attempted (succeeds after recovery join)
      vi.spyOn(mlsService, 'handleMLSWelcomeMessageEvent').mockResolvedValueOnce(undefined as any);

      await conversationService.handleEvent(mockMLSWelcomeMessageEvent);

      await new Promise(resolve => {
        return setImmediate(resolve);
      });

      // Orchestrator triggers a low-level join (performJoinByExternalCommitAPI -> mlsService.joinByExternalCommit)
      expect(mlsService.joinByExternalCommit).toHaveBeenCalled();
    });

    it('wipes local MLS state and retries when welcome fails with ConversationAlreadyExists', async () => {
      const [conversationService, {mlsService}] = await buildConversationService();
      const conversationId = {id: 'conversationId', domain: 'staging.zinfra.io'};
      const mockMLSWelcomeMessageEvent = createMLSWelcomeMessageEventMock(conversationId);

      // Create a base64 group id and its byte-array form to simulate core-crypto error context
      const expectedGroupId = 'AXNhbXBsZQ=='; // base64 for '\u0001sample'
      const conversationIdBytes = new Uint8Array(Buffer.from(expectedGroupId, 'base64'));

      const existsError = CoreCryptoError.Mls.new({
        mlsError: MlsError.ConversationAlreadyExists.new({conversationId: conversationIdBytes}),
      });

      const welcomeSpy = vi
        .spyOn(mlsService, 'handleMLSWelcomeMessageEvent')
        .mockRejectedValueOnce(existsError)
        .mockResolvedValueOnce(undefined as any);

      await conversationService.handleEvent(mockMLSWelcomeMessageEvent);

      await new Promise(resolve => {
        return setImmediate(resolve);
      });

      // Expect a single wipe with the extracted group id, and a single retry of welcome handling
      expect(mlsService.wipeConversation).toHaveBeenCalledTimes(1);
      expect(mlsService.wipeConversation).toHaveBeenCalledWith(expectedGroupId);
      expect(welcomeSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('getConversations', () => {
    function recoveryConversation(id: string, updates: Partial<Conversation> = {}): Conversation {
      return {
        qualified_id: {id, domain: 'test-domain'},
        type: CONVERSATION_TYPE.REGULAR,
        protocol: CONVERSATION_PROTOCOL.MLS,
        group_id: `group-${id}`,
        epoch: 1,
        team: 'team-id',
        creator: 'self-user',
        cells_state: CONVERSATION_CELLS_STATE.DISABLED,
        access: [],
        access_role: [],
        members: {others: [{id: 'other-user', status: 0}]},
        ...updates,
      };
    }

    async function upgradeBlacklistedConversations(conversations: QualifiedId[]): Promise<CoreDatabase> {
      const name = `blacklist-upgrade-${PayloadHelper.getUUID()}`;
      const oldDatabase = await openIndexedDb(name, 8, {
        upgrade(db) {
          db.createObjectStore('conversationBlacklist');
        },
      });
      for (const id of conversations) {
        await oldDatabase.put('conversationBlacklist', id, id.id);
      }
      oldDatabase.close();
      return openDB(name);
    }

    it('recovers persisted MLS team groups after metadata changes while preserving legitimate blacklist entries', async () => {
      const affected = recoveryConversation('affected');
      const renamed = recoveryConversation('renamed', {name: 'Renamed after being blacklisted'});
      const expanded = recoveryConversation('expanded', {
        members: {
          others: [
            {id: 'other-user', status: 0},
            {id: 'new-member', status: 0},
          ],
        },
      });
      const selfOnly = recoveryConversation('self-only', {members: {others: []}});
      const proteus = recoveryConversation('proteus', {protocol: CONVERSATION_PROTOCOL.PROTEUS});
      const canonical = recoveryConversation('canonical', {type: CONVERSATION_TYPE.ONE_TO_ONE, team: undefined});
      const teamless = recoveryConversation('teamless', {team: undefined});
      const recovered = [affected, renamed, expanded, selfOnly];
      const preserved = [proteus, canonical, teamless];
      const candidates = [...recovered, ...preserved];
      const recoveredIds = recovered.map(conversation => {
        return conversation.qualified_id;
      });
      const ids = candidates.map(conversation => {
        return conversation.qualified_id;
      });
      const db = await upgradeBlacklistedConversations(ids);
      try {
        const [service, {apiClient}] = await buildConversationService(db);
        const getByIds = vi
          .spyOn(apiClient.api.conversation, 'getConversationsByQualifiedIds')
          .mockImplementation(async requested => {
            return {
              found: candidates.filter(conversation => {
                return requested.some(id => {
                  return id.id === conversation.qualified_id.id && id.domain === conversation.qualified_id.domain;
                });
              }),
            };
          });
        vi.spyOn(apiClient.api.conversation, 'getQualifiedConversationIds').mockResolvedValue(ids);

        const result = await service.getConversations();

        expect(result.found).toEqual(recovered);
        expect(await db.getAll('conversationBlacklist')).toEqual(
          expect.arrayContaining(
            preserved.map(conversation => {
              return conversation.qualified_id;
            }),
          ),
        );
        expect(await db.getAll('conversationBlacklist')).toHaveLength(3);
        expect(await db.getAll('mlsTeamGroupBlacklistRecovery')).toEqual([]);
        expect(getByIds).toHaveBeenNthCalledWith(1, expect.arrayContaining(ids));
        expect(getByIds).toHaveBeenNthCalledWith(2, recoveredIds);

        const [restarted, {apiClient: restartedClient}] = await buildConversationService(db);
        const restartedFetch = vi
          .spyOn(restartedClient.api.conversation, 'getConversationsByQualifiedIds')
          .mockResolvedValue({found: recovered});
        vi.spyOn(restartedClient.api.conversation, 'getQualifiedConversationIds').mockResolvedValue(ids);

        expect((await restarted.getConversations()).found).toEqual(recovered);
        expect(restartedFetch).toHaveBeenCalledTimes(1);
        expect(restartedFetch).toHaveBeenCalledWith(recoveredIds);
      } finally {
        db.close();
        await deleteIndexedDb(db.name);
      }
    });

    it('keeps recovery queued after a request failure and retries on the next synchronization', async () => {
      const affected = recoveryConversation('retry-affected');
      const db = await upgradeBlacklistedConversations([affected.qualified_id]);
      try {
        const [service, {apiClient}] = await buildConversationService(db);
        const recoveryFetch = vi
          .spyOn(apiClient.api.conversation, 'getConversationsByQualifiedIds')
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValueOnce({found: [affected]});
        const normalList = vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValue({found: []});

        await expect(service.getConversations()).resolves.toEqual({found: []});
        expect(await db.getAll('mlsTeamGroupBlacklistRecovery')).toEqual([affected.qualified_id]);
        expect(await db.getAll('conversationBlacklist')).toEqual([affected.qualified_id]);
        expect(normalList).toHaveBeenLastCalledWith([affected.qualified_id]);

        await service.getConversations();

        expect(recoveryFetch).toHaveBeenCalledTimes(2);
        expect(await db.getAll('mlsTeamGroupBlacklistRecovery')).toEqual([]);
        expect(await db.getAll('conversationBlacklist')).toEqual([]);
        expect(normalList).toHaveBeenLastCalledWith([]);
      } finally {
        db.close();
        await deleteIndexedDb(db.name);
      }
    });

    it('preserves inaccessible entries and retries failed, omitted, and mismatched-domain results', async () => {
      const missing = recoveryConversation('missing').qualified_id;
      const failed = recoveryConversation('failed').qualified_id;
      const omitted = recoveryConversation('omitted').qualified_id;
      const mismatched = recoveryConversation('mismatched').qualified_id;
      const pending = [missing, failed, omitted, mismatched];
      const db = await upgradeBlacklistedConversations(pending);
      try {
        const [service, {apiClient}] = await buildConversationService(db);
        vi.spyOn(apiClient.api.conversation, 'getConversationsByQualifiedIds').mockResolvedValue({
          found: [recoveryConversation(mismatched.id, {qualified_id: {...mismatched, domain: 'another-domain'}})],
          failed: [failed],
          not_found: [missing],
        });
        vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValue({found: []});

        await service.getConversations();

        expect(await db.getAll('conversationBlacklist')).toEqual(expect.arrayContaining(pending));
        expect(await db.getAll('conversationBlacklist')).toHaveLength(4);
        expect(await db.getAll('mlsTeamGroupBlacklistRecovery')).toEqual(
          expect.arrayContaining([failed, omitted, mismatched]),
        );
        expect(await db.getAll('mlsTeamGroupBlacklistRecovery')).toHaveLength(3);
      } finally {
        db.close();
        await deleteIndexedDb(db.name);
      }
    });

    it('returns a list of conversations by conversation ids', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();
      const conversationIds = Array.from({length: 10}, () => {
        return {id: PayloadHelper.getUUID(), domain: 'test.zinfra.io'};
      });
      vi.spyOn(apiClient.api.conversation, 'getConversationsByQualifiedIds').mockResolvedValueOnce({
        found: conversationIds as unknown as Conversation[],
      });

      const conversations = await conversationService.getConversations(conversationIds);
      expect(conversations.found?.length).toBe(conversationIds.length);
    });

    it('returns a full list of conversations if a list of conversations is not provided', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockImplementation(vi.fn());

      await conversationService.getConversations();

      expect(apiClient.api.conversation.getConversationList).toHaveBeenCalled();
    });

    it('includes a list of ids to skip if they exist in db store', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const conversationIdsToSkip = Array.from({length: 2}, () => {
        return {
          id: PayloadHelper.getUUID(),
          domain: 'test.zinfra.io',
        };
      });

      conversationIdsToSkip.forEach(conversationService.blacklistConversation);

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockImplementation(vi.fn());

      await conversationService.getConversations();

      expect(apiClient.api.conversation.getConversationList).toHaveBeenCalledWith(
        expect.arrayContaining(conversationIdsToSkip),
      );
    });
  });

  describe('fetchAllParticipantsClients', () => {
    it('gives the members and clients of a federated conversation', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();
      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValue({
        members: {
          others: [
            {qualified_id: {domain: 'test-domain', id: 'test-id-1'}},
            {qualified_id: {domain: 'test-domain', id: 'test-id-2'}},
          ],
          self: {},
        },
      } as any);
      const members = {
        'test-domain': {
          ['test-id-1']: ['test-client-id-1-user-1'],
          ['test-id-2']: ['test-client-id-1-user-2', 'test-client-id-2-user-2'],
        },
      };

      const fetchedMembers = await conversationService.fetchAllParticipantsClients({id: 'convid', domain: ''});
      expect(fetchedMembers).toEqual(members);
    });
  });

  describe('addUsersToMLSConversation', () => {
    it('should claim key packages for all the users and add them to the group', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'groupId';
      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};

      const otherUsersToAdd = Array(3)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });

      const selfUserToAdd = {id: 'self-user-id', domain: 'local.wire.com', skipOwnClientId: apiClient.clientId};

      const qualifiedUsers = [...otherUsersToAdd, selfUserToAdd];

      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({
        keyPackages: [new Uint8Array(0)],
        failures: [],
      });

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 1,
        group_id: mockGroupId,
      } as unknown as Conversation);

      vi.spyOn(mlsService, 'addUsersToExistingConversation');

      await conversationService.addUsersToMLSConversation({
        qualifiedUsers,
        groupId: mockGroupId,
        conversationId: mockConversationId,
      });

      expect(mlsService.getKeyPackagesPayload).toHaveBeenCalledWith(qualifiedUsers, undefined);
      expect(mlsService.resetKeyMaterialRenewal).toHaveBeenCalledWith(mockGroupId);
    });

    it('should return failure reasons for users it was not possible to claim keys for', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'groupId';
      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};

      const otherUsersToAdd = Array(4)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });

      const selfUserToAdd = {id: 'self-user-id', domain: 'local.wire.com', skipOwnClientId: apiClient.clientId};

      const qualifiedUsers = [...otherUsersToAdd, selfUserToAdd];

      const keysClaimingFailure: AddUsersFailure = {
        reason: AddUsersFailureReasons.OFFLINE_FOR_TOO_LONG,
        users: [otherUsersToAdd[0]],
      };

      vi.spyOn(apiClient.api.user, 'getUserSupportedProtocols').mockImplementation(id => {
        if (id === otherUsersToAdd[2]) {
          return Promise.resolve([CONVERSATION_PROTOCOL.PROTEUS]);
        }
        return Promise.resolve([CONVERSATION_PROTOCOL.MLS, CONVERSATION_PROTOCOL.PROTEUS]);
      });

      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({
        keyPackages: [new Uint8Array(0)],
        failures: [keysClaimingFailure],
      });

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 1,
        group_id: mockGroupId,
      } as unknown as Conversation);

      vi.spyOn(mlsService, 'addUsersToExistingConversation');

      const {failedToAdd} = await conversationService.addUsersToMLSConversation({
        qualifiedUsers,
        groupId: mockGroupId,
        conversationId: mockConversationId,
      });

      expect(failedToAdd).toEqual([keysClaimingFailure]);
    });

    it('recovers and retries when stale-message occurs during add users commit upload', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'groupId-stale-add';
      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};

      const otherUsersToAdd = Array(2)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });
      const qualifiedUsers = [...otherUsersToAdd];

      const staleMessageError = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      );

      const getKPSpy = vi.spyOn(mlsService, 'getKeyPackagesPayload');
      getKPSpy.mockResolvedValue({
        keyPackages: [new Uint8Array(0)],
        failures: [],
      });

      // Simulate commit upload failing once with stale, then succeeding
      vi.spyOn(mlsService, 'addUsersToExistingConversation')
        .mockRejectedValueOnce(staleMessageError)
        .mockResolvedValueOnce(undefined as any);

      const remoteEpoch = 5;
      const localEpoch = 4n;
      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      const getConvSpy = vi.spyOn(apiClient.api.conversation, 'getConversation');
      getConvSpy.mockResolvedValue({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.addUsersToMLSConversation({
        qualifiedUsers,
        groupId: mockGroupId,
        conversationId: mockConversationId,
      });

      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(mockConversationId);
      expect(mlsService.addUsersToExistingConversation).toHaveBeenCalledTimes(2);
    });

    it('updates keying material when self has no key packages to add', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();

      const mockGroupId = 'groupId';
      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
      const selfUserToAdd = {id: 'self-user-id', domain: 'local.wire.com'};

      vi.spyOn(mlsService, 'commitPendingProposals').mockResolvedValueOnce(undefined);
      vi.spyOn(mlsService, 'getClientIdsInGroup').mockResolvedValueOnce([]);
      vi.spyOn(mlsService, 'getKeyPackagesPayload').mockResolvedValueOnce({keyPackages: [], failures: []});
      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id: mockConversationId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 1,
        group_id: mockGroupId,
      } as unknown as Conversation);

      await conversationService.addUsersToMLSConversation({
        qualifiedUsers: [selfUserToAdd],
        groupId: mockGroupId,
        conversationId: mockConversationId,
        updateKeyingMaterialIfEmpty: true,
        commitPendingFirst: true,
      });

      expect(mlsService.commitPendingProposals).toHaveBeenCalledWith(mockGroupId);
      expect(mlsService.addUsersToExistingConversation).not.toHaveBeenCalled();
      expect(mlsService.updateKeyingMaterialForConversation).toHaveBeenCalledWith(mockGroupId);
      expect(mlsService.resetKeyMaterialRenewal).toHaveBeenCalledWith(mockGroupId);
    });
  });

  describe('tryEstablishingMLSGroup', () => {
    it('should add all the users to a MLS group after group was established by the self client', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const selfUserId = {id: 'self-user-id', domain: 'local.wire.com'};

      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
      const mockGroupId = 'groupId';
      const otherUsersToAdd = Array(3)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });

      vi.spyOn(mlsService, 'tryEstablishingMLSGroup').mockResolvedValueOnce(true);
      vi.spyOn(conversationService, 'addUsersToMLSConversation').mockResolvedValueOnce({
        conversation: {members: {others: []}},
      } as any);

      await conversationService.tryEstablishingMLSGroup({
        conversationId: mockConversationId,
        groupId: mockGroupId,
        qualifiedUsers: otherUsersToAdd,
        selfUserId,
      });

      expect(conversationService.addUsersToMLSConversation).toHaveBeenCalledWith({
        conversationId: mockConversationId,
        groupId: mockGroupId,
        qualifiedUsers: [...otherUsersToAdd, {...selfUserId, skipOwnClientId: apiClient.clientId}],
      });
    });

    it('should not add any users if MLS group was not established by the self client', async () => {
      const [conversationService, {mlsService}] = await buildConversationService();
      const selfUserId = {id: 'self-user-id', domain: 'local.wire.com'};

      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
      const mockGroupId = 'groupId';
      const otherUsersToAdd = Array(3)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });

      vi.spyOn(mlsService, 'tryEstablishingMLSGroup').mockResolvedValueOnce(false);
      vi.spyOn(conversationService, 'addUsersToMLSConversation');

      await conversationService.tryEstablishingMLSGroup({
        conversationId: mockConversationId,
        groupId: mockGroupId,
        qualifiedUsers: otherUsersToAdd,
        selfUserId,
      });

      expect(conversationService.addUsersToMLSConversation).not.toHaveBeenCalled();
    });

    it('throws when self user domain does not match conversation domain', async () => {
      const [conversationService, {mlsService}] = await buildConversationService();
      const selfUserId = {id: 'self-user-id', domain: 'local.wire.com'};

      const mockConversationId = {id: PayloadHelper.getUUID(), domain: 'staging.zinfra.io'};
      const mockGroupId = 'groupId';
      const otherUsersToAdd = Array(3)
        .fill(0)
        .map(() => {
          return {id: PayloadHelper.getUUID(), domain: 'local.wire.com'};
        });

      const addUsersSpy = vi.spyOn(conversationService, 'addUsersToMLSConversation');

      await expect(
        conversationService.tryEstablishingMLSGroup({
          conversationId: mockConversationId,
          groupId: mockGroupId,
          qualifiedUsers: otherUsersToAdd,
          selfUserId,
        }),
      ).rejects.toThrow('does not match conversation domain');

      expect(mlsService.tryEstablishingMLSGroup).not.toHaveBeenCalled();
      expect(addUsersSpy).not.toHaveBeenCalled();
    });
  });

  describe('reactToKeyMaterialUpdateFailure', () => {
    function getKeyMaterialFailureHandler(mlsService: MLSService): KeyMaterialFailureCallback {
      const onMock = mlsService.on as Mock;
      const call = onMock.mock.calls.find(([event]) => {
        return event === MLSServiceEvents.KEY_MATERIAL_UPDATE_FAILURE;
      });

      if (call === undefined) {
        throw new Error('Key material failure callback was not registered');
      }

      return call[1] as KeyMaterialFailureCallback;
    }

    it('resets a broken MLS conversation', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const groupId = 'group-1';
      const qualified_id = {id: 'conv-1', domain: 'staging.zinfra.io'};

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({
        found: [{group_id: groupId, qualified_id, protocol: CONVERSATION_PROTOCOL.MLS, epoch: 1}] as any,
      });

      const resetSpy = vi.spyOn(conversationService as any, 'handleBrokenMLSConversation').mockResolvedValue(undefined);
      const addUsersSpy = vi.spyOn(conversationService, 'addUsersToMLSConversation');

      const handler = getKeyMaterialFailureHandler(mlsService);

      const brokenErr = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.BROKEN_MLS_CONVERSATION}),
      );

      await handler({error: brokenErr, groupId});

      expect(resetSpy).toHaveBeenCalledWith(qualified_id);
      expect(addUsersSpy).not.toHaveBeenCalled();
    });

    it('adds missing users when group is out of sync', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const groupId = 'group-2';
      const qualified_id = {id: 'conv-2', domain: 'staging.zinfra.io'};
      const missingUsers: QualifiedId[] = [
        {id: 'u1', domain: 'staging.zinfra.io'},
        {id: 'u2', domain: 'staging.zinfra.io'},
      ];

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({
        found: [{group_id: groupId, qualified_id, protocol: CONVERSATION_PROTOCOL.MLS, epoch: 1}] as any,
      });

      const addUsersSpy = vi
        .spyOn(conversationService as any, 'performAddUsersToMLSConversationAPI')
        .mockResolvedValue({
          conversation: {},
        } as any);
      const resetSpy = vi.spyOn(conversationService as any, 'handleBrokenMLSConversation').mockResolvedValue(undefined);

      const handler = getKeyMaterialFailureHandler(mlsService);

      const outOfSyncErr = makeMlsMessageRejectedError(
        serializeAbortReason({
          message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_GROUP_OUT_OF_SYNC,
          missing_users: missingUsers,
        }),
      );

      await handler({error: outOfSyncErr, groupId});

      expect(addUsersSpy).toHaveBeenCalledWith({
        groupId,
        conversationId: qualified_id,
        qualifiedUsers: missingUsers,
      });
      expect(resetSpy).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent recoveries for the same group id', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const groupId = 'group-dup';
      const qualified_id = {id: 'conv-dup', domain: 'staging.zinfra.io'};

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValue({
        found: [{group_id: groupId, qualified_id, protocol: CONVERSATION_PROTOCOL.MLS, epoch: 1}] as any,
      });

      // Make the recovery hang until we resolve it, to simulate overlapping calls
      let resolveDeferred: (() => void) | undefined;
      const deferred = new Promise<void>(res => {
        return (resolveDeferred = res);
      });
      const resetSpy = vi
        .spyOn(conversationService as any, 'handleBrokenMLSConversation')
        .mockReturnValue(deferred as any);

      const handler = getKeyMaterialFailureHandler(mlsService);

      const brokenErr = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.BROKEN_MLS_CONVERSATION}),
      );

      const p1 = handler({error: brokenErr, groupId});
      const p2 = handler({error: brokenErr, groupId});

      // Complete the first recovery
      if (resolveDeferred) {
        resolveDeferred();
      }
      await Promise.allSettled([p1, p2]);

      expect(resetSpy).toHaveBeenCalledTimes(1);
    });

    it('handles stale-message by rejoining via external commit and emits recovery event', async () => {
      const [conversationService, {apiClient, mlsService}] = await buildConversationService();
      const groupId = 'group-stale';
      const qualified_id = {id: 'conv-stale', domain: 'staging.zinfra.io'};

      vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({
        found: [{group_id: groupId, qualified_id, protocol: CONVERSATION_PROTOCOL.MLS, epoch: 2}] as any,
      });

      const handler = getKeyMaterialFailureHandler(mlsService);

      const staleMessageError = makeMlsMessageRejectedError(
        serializeAbortReason({message: UPLOAD_COMMIT_BUNDLE_ABORT_REASONS.MLS_STALE_MESSAGE}),
      );

      const remoteEpoch = 3;
      const localEpoch = 2n;

      vi.spyOn(mlsService, 'getSafeEpoch').mockReturnValue(task.fromResult(Result.ok(localEpoch)));

      vi.spyOn(apiClient.api.conversation, 'getConversation').mockResolvedValueOnce({
        qualified_id,
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: remoteEpoch,
        group_id: groupId,
      } as unknown as Conversation);

      await handler({error: staleMessageError, groupId});

      // Expect a rejoin on stale and a recovery event
      expect(conversationService.joinByExternalCommit).toHaveBeenCalledWith(qualified_id);
      expect(conversationService.emit).toHaveBeenCalledWith('MLSConversationRecovered', {conversationId: qualified_id});
    });
  });

  describe('groupIdConversationMap cache', () => {
    function makeConversation(group_id: string, id: string): Conversation {
      return {
        group_id,
        qualified_id: {id, domain: 'staging.zinfra.io'},
        protocol: CONVERSATION_PROTOCOL.MLS,
        epoch: 1,
      } as unknown as Conversation;
    }

    it('refreshGroupIdConversationMap builds the cache from backend list', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const conv1 = makeConversation('g-1', 'c-1');
      const conv2 = makeConversation('g-2', 'c-2');

      const getListSpy = vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({
        found: [conv1, conv2],
      });

      await (conversationService as any).refreshGroupIdConversationMap();

      expect(getListSpy).toHaveBeenCalledTimes(1);

      // Validate through the private cache map
      const cache: Map<string, Conversation> = (conversationService as any).groupIdConversationMap;
      expect(cache.get('g-1')?.qualified_id.id).toBe('c-1');
      expect(cache.get('g-2')?.qualified_id.id).toBe('c-2');
    });

    it('getConversationByGroupId uses cache when available without backend call', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const conv = makeConversation('g-hit', 'c-hit');
      // Pre-populate cache
      (conversationService as any).groupIdConversationMap.set('g-hit', conv);

      const getListSpy = vi.spyOn(apiClient.api.conversation, 'getConversationList').mockImplementation(() => {
        return Promise.reject(new Error('should not be called'));
      });

      const result: Conversation | undefined = await (conversationService as any).getConversationByGroupId('g-hit');
      expect(result?.qualified_id.id).toBe('c-hit');
      expect(getListSpy).not.toHaveBeenCalled();
    });

    it('getConversationByGroupId refreshes on cache miss and returns undefined if not found', async () => {
      const [conversationService, {apiClient}] = await buildConversationService();

      const getListSpy = vi.spyOn(apiClient.api.conversation, 'getConversationList').mockResolvedValueOnce({
        found: [makeConversation('g-else', 'c-else')],
      });

      const result: Conversation | undefined = await (conversationService as any).getConversationByGroupId('g-missing');
      expect(result).toBeUndefined();
      expect(getListSpy).toHaveBeenCalledTimes(1);
    });
  });
});

function generateImage(): ImageMessageFixture {
  const image = {
    data: Buffer.from([]),
    height: 123,
    type: 'image/jpeg',
    width: 456,
  };
  return {
    image,
    asset: {
      cipherText: Buffer.from([]),
      key: '',
      keyBytes: Buffer.from([]),
      sha256: Buffer.from([]),
      token: '',
      domain: 'example.com',
    },
  };
}
