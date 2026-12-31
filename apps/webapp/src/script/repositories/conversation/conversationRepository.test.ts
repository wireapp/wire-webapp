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
import 'fake-indexeddb/auto';
import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../test/vitest/reactTestSetup';

import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {faker} from '@faker-js/faker';
import {waitFor} from '@testing-library/react';
import {assertNotNullOrUndefined} from '@sindresorhus/is';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi} from 'vitest';
import {GenericMessage} from '@wireapp/protocol-messaging';
import {ClientClassification} from '../../apiClient/client/clientClassification';
import {ConnectionStatus} from '../../apiClient/connection/connectionStatus';
import {
  ADD_PERMISSION,
  Conversation as BackendConversation,
  CONVERSATION_ACCESS,
  CONVERSATION_LEGACY_ACCESS_ROLE,
  CONVERSATION_TYPE,
  MLSConversation as BackendMLSConversation,
  CONVERSATION_CELLS_STATE,
  GROUP_CONVERSATION_TYPE,
} from '../../apiClient/conversation/conversation';
import {RemoteConversations} from '../../apiClient/conversation/remoteConversations';
import {RECEIPT_MODE} from '../../apiClient/conversation/data/conversationReceiptModeUpdateData';
import type {ValidatedMeetingConversation} from '../../apiClient/conversation/conversationSchema';
import {
  ConversationProtocolUpdateEvent,
  ConversationCreateEvent,
  ConversationCreateMeetingEvent,
  ConversationDeleteEvent,
  ConversationDeleteMeetingEvent,
  ConversationMemberJoinEvent,
  CONVERSATION_EVENT,
  ConversationMLSWelcomeEvent,
  ConversationMLSResetEvent,
} from '../../apiClient/event/conversationEvent';
import {BackendError} from '../../apiClient/http/backendError';
import {BackendErrorLabel} from '../../apiClient/http/backendErrorLabel';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../apiClient/user/qualifiedId';
import {ClientMLSError, ClientMLSErrorLabel} from '../../core/messagingProtocols/mls/mlsService/clientMlsError';
import {GenericMessageType} from '../../core/conversation/genericMessageType';
import {amplify} from 'amplify';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import ko from 'knockout';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';

import {CALL_TYPE, CONV_TYPE, STATE as CALL_STATE} from '@wireapp/avs';
import {WebAppEvents} from '../../webAppEvents';

import {PrimaryModal} from '../../components/modals/primaryModal';
import {createMediaDevicesHandlerForTest} from '../media/testSupport/mediaDevicesHandlerTestSupport';
import {SystemMessageType} from '../../message/systemMessageType';
import {Call} from '../calling/call';
import type {CallingRepository} from '../calling/callingRepository';
import {CallState} from '../calling/callState';
import {LEAVE_CALL_REASON} from '../calling/enum/leaveCallReason';
import {ClientEntity} from '../client/clientEntity';
import {ConnectionEntity} from '../connection/connectionEntity';
import {ConnectionRepository} from '../connection/connectionRepository';
import {CryptographyMapper} from '../cryptography/cryptographyMapper';
import {Conversation} from '../entity/conversation';
import {CompositeMessage} from '../entity/message/compositeMessage';
import {ContentMessage} from '../entity/message/contentMessage';
import {Message} from '../entity/message/message';
import {User} from '../entity/user/user';
import {Participant} from '../calling/participant';
import {ClientEvent, CONVERSATION} from '../event/client';
import {EventSource} from '../event/eventSource';
import {EventRepository} from '../event/eventRepository';
import {EventService} from '../event/eventService';
import {NOTIFICATION_HANDLING_STATE} from '../event/notificationHandlingState';
import {SelfRepository} from '../self/selfRepository';
import type {ConversationRecord} from '../storage/record/conversationRecord';
import type {LegacyEventRecord} from '../storage/record/eventRecord';
import {StorageService} from '../storage/storageService';
import {StorageSchemata} from '../storage/storageSchemata';
import {TeamRepository} from '../team/teamRepository';
import {TeamState} from '../team/teamState';
import {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';
import {Config} from '../../config';
import {ConversationError} from '../../error/conversationError';
import {
  generateConversation as _generateConversation,
  generateAPIConversation,
} from '../../../../test/helper/conversationGenerator';
import {createDeleteEvent, createMessageAddEvent} from '../../../../test/helper/eventGenerator';
import type {Translate} from '../../util/localizerUtil/translationTypes';
import type {APIClient} from '../../service/apiClientSingleton';
import {translateForTest} from '../../util/test/translateForTest';
import {escapeRegex} from '../../util/sanitizationUtil';
import {
  createExecutingFireAndForgetInvokerForTest,
  expectFireAndForgetInvokerErrorsForTest,
} from '../../commons/util/testUtils';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {registerCallCanvasContextForTest} from '../../util/test/mock/callCanvas.mock';
import {createUuid} from '../../util/uuid';

import {ConversationDatabaseData, ConversationMapper} from './conversationMapper';
import {CONVERSATION_READONLY_STATE, ConversationRepository} from './conversationRepository';
import {ConversationService} from './conversationService';
import {ConversationState} from './conversationState';
import {EventMapper} from './eventMapper';
import {ConversationStatus} from './conversationStatus';
import {ConversationVerificationState} from './conversationVerificationState';
import {
  type ButtonActionConfirmationEvent,
  type ButtonActionEvent,
  type DeleteEvent,
  EventBuilder,
  type MessageHiddenEvent,
} from './eventBuilder/eventBuilder';
import {MessageRepository} from './messageRepository';
import {NOTIFICATION_STATE} from './notificationSetting';

import {entities, payload} from '../../../../test/api/payloads';
import {TestFactory} from '../../../../test/helper/testFactory';
import {createMockHttpServer, MockHttpServer} from '../../../../test/helper/mockHttpServer';
import {generateUser as generateUserWithProfileAssets} from '../../../../test/helper/userGenerator';
import {Core} from '../../service/coreSingleton';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';

// Repository tests do not exercise profile asset mapping; empty assets avoid starting avatar updates.
function generateUser(qualifiedUserId?: QualifiedId): User {
  return generateUserWithProfileAssets(qualifiedUserId, {assets: []});
}

type ConversationRepositoryTestDependencies = {
  readonly conversationState: ConversationState;
  readonly teamState: TeamState;
  readonly userState: UserState;
  readonly eventRepository: EventRepository;
  readonly callingRepository: Pick<CallingRepository, 'findCall' | 'leaveCall'>;
  readonly userRepository: UserRepository;
  readonly teamRepository: TeamRepository;
  readonly messageRepository: MessageRepository;
  readonly conversationService: ConversationService;
  readonly core: Core;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
};
type ConversationRepositoryTestFixture = readonly [ConversationRepository, ConversationRepositoryTestDependencies];
const conversationRepositoriesForSubscriptionCleanup = new Set<ConversationRepository>();

async function exposeConversationRepositoryForTest(testFactory: TestFactory): Promise<ConversationRepository> {
  const conversationRepository = await testFactory.exposeConversationActors();
  conversationRepositoriesForSubscriptionCleanup.add(conversationRepository);

  return conversationRepository;
}

type GeneratedConversation = {
  members: {others: {qualified_id: QualifiedId}[]; self: {}};
  name: string;
  protocol: CONVERSATION_PROTOCOL;
  qualified_id: QualifiedId;
  receipt_mode: number;
  team: string;
  type: CONVERSATION_TYPE;
};

function getCoreConversationServiceForTest(): NonNullable<NonNullable<Core['service']>['conversation']> {
  const service = requireValueForTest(container.resolve(Core).service);

  return requireValueForTest(service.conversation);
}

function getMlsServiceForTest(core: Core = container.resolve(Core)): NonNullable<NonNullable<Core['service']>['mls']> {
  const service = requireValueForTest(core.service);

  return requireValueForTest(service.mls);
}

function getConversationServiceFromCoreForTest(core: Core): NonNullable<NonNullable<Core['service']>['conversation']> {
  return requireValueForTest(requireValueForTest(core.service).conversation);
}

function createConversationCoreForTest(): Core {
  return createCoreTestFixture({
    backendFeatures: {isFederated: false},
    service: {
      mls: {conversationExists: vi.fn(), wipeConversation: vi.fn(), getEpoch: vi.fn()},
      conversation: {
        blacklistConversation: vi.fn(),
        removeConversationFromBlacklist: vi.fn(),
        establishMLS1to1Conversation: vi.fn(),
        isMLSGroupEstablishedLocally: vi.fn(),
        mlsGroupExistsLocally: vi.fn(),
        wipeMLSConversation: vi.fn(),
        addUsersToProteusConversation: vi.fn(),
        addUsersToMLSConversation: vi.fn(),
        removeUserFromConversation: vi.fn(),
        removeUsersFromMLSConversation: vi.fn(),
      },
    },
  });
}

function buildConversationRepository(
  translate: Translate,
  isMarkAsUnreadFeatureEnabled: boolean = false,
  navigateToMeetingJoin?: (url: string) => void,
): ConversationRepositoryTestFixture {
  const teamState = new TeamState();
  const conversationState = new ConversationState();
  // @ts-ignore
  const conversationService = {
    deleteConversation: noop,
    deleteConversationFromDb: noop,
    wipeMLSCapableConversation: noop,
    postBots: noop,
    saveConversationStateInDb: noop,
    loadConversationStatesFromDb: async <RecordType>(): Promise<RecordType[]> => {
      return [];
    },
    saveConversationsInDb: async (conversations: ConversationRecord[]): Promise<ConversationRecord[]> => {
      return conversations;
    },
    wipeMLSConversation: noop,
  } as ConversationService;
  const messageRepository = {setClientMismatchHandler: noop} as unknown as MessageRepository;
  const callingRepository: Pick<CallingRepository, 'findCall' | 'leaveCall'> = {
    findCall: vi.fn<CallingRepository['findCall']>(),
    leaveCall: noop,
  };
  const connectionRepository = {
    setDeleteConnectionRequestConversationHandler: noop,
  } as unknown as ConnectionRepository;
  const eventRepository = {
    eventService: new EventService(),
    injectEvent: noop,
    injectEvents: noop,
  } as unknown as EventRepository;
  const selfRepository = {on: noop} as unknown as SelfRepository;
  const teamRepository = {} as TeamRepository;
  const userRepository = {on: noop} as unknown as UserRepository;
  const userState = new UserState();
  const core = createConversationCoreForTest();
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const apiClientForEventMapper = {context: undefined} as unknown as APIClient;
  const eventMapper = new EventMapper(apiClientForEventMapper, translate);

  const conversationRepository = new ConversationRepository(
    conversationService,
    messageRepository,
    connectionRepository,
    eventRepository,
    teamRepository,
    userRepository,
    selfRepository,
    {} as any,
    callingRepository as CallingRepository,
    {} as any,
    translate,
    {isMarkAsUnreadFeatureEnabled},
    fireAndForgetInvoker,
    userState,
    teamState,
    conversationState,
    {} as any,
    core,
    navigateToMeetingJoin,
    eventMapper,
  );
  conversationRepositoriesForSubscriptionCleanup.add(conversationRepository);

  return [
    conversationRepository,
    {
      conversationState,
      teamState,
      userState,
      eventRepository,
      callingRepository,
      userRepository,
      teamRepository,
      messageRepository,
      conversationService,
      core,
      fireAndForgetInvoker,
    },
  ] as const;
}

function unsubscribeConversationRepositoryEventsFromPreviousTest(): void {
  conversationRepositoriesForSubscriptionCleanup.forEach(conversationRepository => {
    amplify.unsubscribe(WebAppEvents.CONVERSATION.DELETE, conversationRepository['onConversationDeleteRequested']);
    amplify.unsubscribe(
      WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND,
      conversationRepository['onBackendConversationEvent'],
    );
    amplify.unsubscribe(WebAppEvents.CONVERSATION.MAP_CONNECTION, conversationRepository['onConnectionMapped']);
    amplify.unsubscribe(WebAppEvents.CONVERSATION.MISSED_EVENTS, conversationRepository['onMissedEvents']);
    amplify.unsubscribe(
      WebAppEvents.CONVERSATION.PERSIST_STATE,
      conversationRepository['onConversationStatePersistRequested'],
    );
    amplify.unsubscribe(
      WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE,
      conversationRepository['setNotificationHandlingState'],
    );
    amplify.unsubscribe(WebAppEvents.TEAM.MEMBER_LEAVE, conversationRepository['onTeamMemberLeave']);
    amplify.unsubscribe(WebAppEvents.USER.UNBLOCKED, conversationRepository['onUserUnblocked']);
    amplify.unsubscribe(
      WebAppEvents.CONVERSATION.INJECT_LEGAL_HOLD_MESSAGE,
      conversationRepository['onLegalHoldMessageInjectionRequested'],
    );
    window.removeEventListener(
      WebAppEvents.CONVERSATION.JOIN,
      conversationRepository['onJoinLinkRequested'] as unknown as EventListener,
    );
  });
  conversationRepositoriesForSubscriptionCleanup.clear();
}

// eslint-disable-next-line vitest/require-top-level-describe -- Release subscriptions created by any suite in this file.
afterEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

describe('conversation group selection', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it('selects self-team groups separately from groups across all teams', () => {
    const [conversationRepository, {conversationState, userState}] = buildConversationRepository(translateForTest);
    const selfTeamId = 'self-team';
    const selfUser = new User(createUuid(), '', translateForTest);
    selfUser.teamId = selfTeamId;
    userState.self(selfUser);

    const selfTeamConversation = _generateConversation();
    selfTeamConversation.teamId = selfTeamId;
    const otherTeamConversation = _generateConversation();
    otherTeamConversation.teamId = 'other-team';
    const conversationWithoutTeam = _generateConversation();
    conversationWithoutTeam.teamId = '';
    const allGroupConversations = [selfTeamConversation, otherTeamConversation, conversationWithoutTeam];
    conversationState.conversations(allGroupConversations);

    const actualSelfTeamConversations = conversationRepository.getAllTeamGroupConversations();
    const actualAllGroupConversations = conversationRepository.getAllGroupConversations();

    expect(actualSelfTeamConversations).toEqual([selfTeamConversation]);
    expect(actualAllGroupConversations).toEqual(allGroupConversations);
  });

  it('does not match empty conversation and self-user team IDs', () => {
    const [conversationRepository, {conversationState, userState}] = buildConversationRepository(translateForTest);
    const selfUser = new User(createUuid(), '', translateForTest);
    selfUser.teamId = '';
    userState.self(selfUser);

    const conversationWithoutTeam = _generateConversation();
    conversationWithoutTeam.teamId = '';
    conversationState.conversations([conversationWithoutTeam]);

    const actualConversations = conversationRepository.getAllTeamGroupConversations();

    expect(actualConversations).toEqual([]);
  });
});

describe('ConversationRepository detached subscriptions', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it('starts ephemeral cleanup for each conversation and reports each failure independently', async () => {
    const [conversationRepository, {conversationState, eventRepository, fireAndForgetInvoker}] =
      buildConversationRepository(translateForTest);
    const firstConversation = _generateConversation();
    const secondConversation = _generateConversation();
    conversationState.conversations([firstConversation, secondConversation]);
    const firstLoad = Promise.withResolvers<never>();
    const secondLoad = Promise.withResolvers<never>();
    const loadEphemeralEvents = vi
      .spyOn(eventRepository.eventService, 'loadEphemeralEvents')
      .mockReturnValueOnce(firstLoad.promise)
      .mockReturnValueOnce(secondLoad.promise);

    const cleanup = conversationRepository.cleanupEphemeralMessages();

    expect(loadEphemeralEvents.mock.calls).toEqual([[firstConversation.id], [secondConversation.id]]);
    await cleanup;

    const firstError = new Error('First conversation cleanup failed');
    const secondError = new Error('Second conversation cleanup failed');
    firstLoad.reject(firstError);
    secondLoad.reject(secondError);
    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [firstError, secondError]);
  });
  describe('native meeting links', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('routes an explicit conversation kind through the existing conversation join flow', async () => {
      const navigate = vi.fn();
      const showModal = vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
        return undefined;
      });
      const [repository, {conversationService}] = buildConversationRepository(translateForTest, false, navigate);
      conversationService.getConversationJoin = vi.fn().mockResolvedValue({
        id: 'conversation-id',
        name: 'Conversation',
        has_password: false,
      });

      await repository['onJoinLink']({
        detail: {kind: 'conversation', domain: 'example.com', key: 'key', code: 'code'},
      });

      expect(conversationService.getConversationJoin).toHaveBeenCalledWith('key', 'code');
      expect(showModal).toHaveBeenCalledWith(
        PrimaryModal.type.CONFIRM,
        expect.any(Object),
        undefined,
        translateForTest,
      );
      expect(navigate).not.toHaveBeenCalled();
    });

    it.each([undefined, null, ''])('rejects a missing meeting domain: %s', async domain => {
      const navigate = vi.fn();
      const showModal = vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
        return undefined;
      });
      const [repository] = buildConversationRepository(translateForTest, false, navigate);

      await repository['onJoinLink']({detail: {kind: 'meeting', domain, key: 'key', code: 'code'}});

      expect(navigate).not.toHaveBeenCalled();
      expect(showModal).toHaveBeenCalledWith(
        PrimaryModal.type.ACKNOWLEDGE,
        expect.objectContaining({
          text: {
            message: 'meetingJoin.invalidDescription',
            title: 'meetingJoin.invalidHeadline',
          },
        }),
        undefined,
        translateForTest,
      );
    });
  });

  it('routes native meeting events to meeting auth instead of conversation endpoints', async () => {
    const navigate = vi.fn();
    const [repository] = buildConversationRepository(translateForTest, false, navigate);
    await repository['onJoinLink']({
      detail: {
        kind: 'meeting',
        domain: 'example.com',
        key: 'key&injected=1',
        code: 'code#fragment',
      },
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    const url = new URL(navigate.mock.calls[0][0], 'https://app.example.com');
    expect(url.pathname).toBe('/meeting-join');
    expect(url.searchParams.get('domain')).toBe('example.com');
    expect(url.searchParams.get('key')).toBe('key&injected=1');
    expect(url.searchParams.get('code')).toBe('code#fragment');
    expect(url.searchParams.get('injected')).toBeNull();
  });

  it('reports rejected backend conversation events to the injected invoker', async () => {
    const [, {fireAndForgetInvoker}] = buildConversationRepository(translateForTest);

    amplify.publish(WebAppEvents.CONVERSATION.EVENT_FROM_BACKEND, undefined, EventRepository.SOURCE.STREAM);

    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [
      expect.objectContaining({message: 'Conversation Repository Event Handling: Event missing'}),
    ]);
  });

  it('reports rejected conversation state persistence to the injected invoker', async () => {
    const [, {conversationService, fireAndForgetInvoker}] = buildConversationRepository(translateForTest);
    const error = new Error('Conversation state persistence failed');
    vi.spyOn(conversationService, 'saveConversationStateInDb').mockRejectedValue(error);

    amplify.publish(WebAppEvents.CONVERSATION.PERSIST_STATE, _generateConversation());

    await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [error]);
  });
});

describe('ConversationRepository', () => {
  registerCallCanvasContextForTest({afterEach, beforeEach});

  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  const originalPrimaryModalShow = PrimaryModal.show;
  let testFactory: TestFactory;

  let conversation_et = _generateConversation();
  let selfConversation = _generateConversation({type: CONVERSATION_TYPE.SELF});
  let self_user_et;
  let server: MockHttpServer;
  let storage_service: StorageService;
  const messageSenderId = createUuid();

  const _findConversation = (conversation: Conversation, conversations: () => Conversation[]): Conversation => {
    return ko.utils.arrayFirst(conversations(), _conversation => {
      return _conversation.id === conversation.id;
    });
  };

  beforeAll(async () => {
    server = createMockHttpServer();
    server.autoRespond = true;

    const ping_url = `${Config.getConfig().BACKEND_REST}/conversations/${conversation_et.id}/knock`;
    server.respondWith('POST', ping_url, [
      HTTP_STATUS.CREATED,
      {'Content-Type': 'application/json'},
      JSON.stringify(payload.conversations.knock.post),
    ]);

    server.respondWith('GET', new RegExp(`${Config.getConfig().BACKEND_REST}/users\\?ids=${messageSenderId}`), [
      HTTP_STATUS.OK,
      {'Content-Type': 'application/json'},
      JSON.stringify([]),
    ]);

    server.respondWith('POST', new RegExp(`${escapeRegex(Config.getConfig().BACKEND_REST)}/list-users(?:\\?[^#]*)?$`), [
      HTTP_STATUS.OK,
      {'Content-Type': 'application/json'},
      JSON.stringify({failed: [], found: [], not_found: []}),
    ]);

    const mark_as_read_url = `${Config.getConfig().BACKEND_REST}/conversations/${conversation_et.id}/self`;
    server.respondWith('PUT', mark_as_read_url, [HTTP_STATUS.OK, {}, '']);
  });

  beforeEach(async () => {
    testFactory = new TestFactory(createConversationCoreForTest());
    await testFactory.exposeCallingActors();
    const initialConversationRepository = requireValueForTest(testFactory.conversation_repository);
    conversationRepositoriesForSubscriptionCleanup.add(initialConversationRepository);

    const conversationRepository = await exposeConversationRepositoryForTest(testFactory);
    amplify.publish(WebAppEvents.EVENT.NOTIFICATION_HANDLING_STATE, NOTIFICATION_HANDLING_STATE.WEB_SOCKET);
    storage_service = conversationRepository['conversationService']['storageService'];

    vi.spyOn(testFactory.event_repository, 'injectEvent').mockResolvedValue(undefined);
    conversation_et = _generateConversation();
    selfConversation = _generateConversation({type: CONVERSATION_TYPE.SELF});
    conversation_et.id = payload.conversations.knock.post.conversation;
    vi.spyOn(conversationRepository['conversationService'], 'saveConversationStateInDb').mockResolvedValue({} as any);
    await conversationRepository['saveConversation'](selfConversation);
    await conversationRepository['saveConversation'](conversation_et);
  });

  afterEach(() => {
    PrimaryModal.show = originalPrimaryModalShow;
  });

  afterEach(() => {
    const conversationRepository = requireValueForTest(testFactory.conversation_repository);
    conversationRepository['conversationState'].conversations.removeAll();
    testFactory.dispose();
    container.clearInstances();
  });

  describe('translation injection', () => {
    it('uses the injected translate function for delete conversation error modal copy', async () => {
      const translate = vi.fn((translationKey: Parameters<Translate>[0]) => {
        return `translated:${translationKey}`;
      }) as Translate;
      const [conversationRepository, {conversationService, teamState}] = buildConversationRepository(translate);
      const primaryModalShow = vi.fn();
      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      conversation.name('Example conversation');
      teamState.team({id: createUuid()} as any);
      conversationService.deleteConversation = vi.fn().mockRejectedValue(new Error('Expected unit test error')) as any;
      PrimaryModal.show = primaryModalShow;

      await conversationRepository.deleteConversation(conversation);

      expect(translate).toHaveBeenCalledWith('modalConversationDeleteErrorMessage', {
        name: conversation.name(),
      });
      expect(translate).toHaveBeenCalledWith('modalConversationDeleteErrorHeadline');
      expect(primaryModalShow).toHaveBeenCalledWith(
        PrimaryModal.type.ACKNOWLEDGE,
        expect.objectContaining({
          text: expect.objectContaining({
            message: 'translated:modalConversationDeleteErrorMessage',
            title: 'translated:modalConversationDeleteErrorHeadline',
          }),
        }),
        undefined,
        translate,
      );
    });
  });

  afterAll(async () => {
    server.restore();
    await storage_service.clearStores();
  });

  describe('saveConversation', () => {
    it('preserves existing participants when new conversation lacks them', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const user = generateUser();
      const existing = _generateConversation({type: CONVERSATION_TYPE.ONE_TO_ONE, users: [user]});
      await conversationRepository['saveConversation'](existing);

      const shell = _generateConversation({id: existing.qualifiedId, type: CONVERSATION_TYPE.ONE_TO_ONE, users: []});
      await conversationRepository['saveConversation'](shell);

      const stored = requireValueForTest(
        conversationRepository['conversationState'].findConversation(existing.qualifiedId),
      );
      expect(stored.participating_user_ids()).toHaveLength(1);
      expect(stored.participating_user_ids()[0]).toEqual(user.qualifiedId);
    });

    it('updates observable-backed properties when merging into an existing conversation', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const existing = _generateConversation({name: 'Old title'});
      await conversationRepository['saveConversation'](existing);

      const updated = _generateConversation({
        id: existing.qualifiedId,
        name: 'New title',
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      await conversationRepository['saveConversation'](updated);

      const stored = requireValueForTest(
        conversationRepository['conversationState'].findConversation(existing.qualifiedId),
      );
      expect(stored.name()).toBe('New title');
      expect(stored.groupConversationType()).toBe(GROUP_CONVERSATION_TYPE.MEETING);
      expect(stored.display_name()).toBe('New title');
    });

    it('preserves guest status when merging into an existing conversation', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const existing = _generateConversation({name: 'Old title'});
      existing.isGuest(true);
      await conversationRepository['saveConversation'](existing);

      const updated = _generateConversation({
        id: existing.qualifiedId,
        name: 'New title',
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      await conversationRepository['saveConversation'](updated);

      const stored = requireValueForTest(
        conversationRepository['conversationState'].findConversation(existing.qualifiedId),
      );
      expect(stored.name()).toBe('New title');
      expect(stored.isGuest()).toBe(true);
    });
  });

  describe('fetchConversationById', () => {
    it.each([
      {code: HTTP_STATUS.NOT_FOUND, label: BackendErrorLabel.NO_CONVERSATION, shouldDelete: true},
      {code: HTTP_STATUS.NOT_FOUND, label: 'no-endpoint', shouldDelete: false},
      {code: HTTP_STATUS.NOT_FOUND, label: undefined, shouldDelete: false},
      {code: HTTP_STATUS.SERVICE_UNAVAILABLE, label: BackendErrorLabel.NO_CONVERSATION, shouldDelete: false},
      {code: undefined, label: BackendErrorLabel.NO_CONVERSATION, shouldDelete: false},
      {code: undefined, label: undefined, shouldDelete: false},
    ])(
      'handles fetch error $code / $label without mistaking it for a missing conversation',
      async ({code, label, shouldDelete}) => {
        const repository = requireValueForTest(testFactory.conversation_repository);
        const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS});
        await repository['saveConversation'](conversation);
        const error = Object.assign(new Error('Conversation fetch failed'), {code, label});
        vi.spyOn(repository['conversationService'], 'getConversationById').mockRejectedValue(error);
        const deleteLocally = vi.spyOn(repository, 'deleteConversationLocally');
        const deleteFromDb = vi
          .spyOn(repository['conversationService'], 'deleteConversationFromDb')
          .mockResolvedValue(conversation.id);
        const wipeMLS = vi
          .spyOn(repository['conversationService'], 'wipeMLSCapableConversation')
          .mockResolvedValue(undefined);
        vi.spyOn(repository['callingRepository'], 'leaveCall').mockImplementation(noop);

        await expect(repository['fetchConversationById'](conversation.qualifiedId)).rejects.toBeInstanceOf(
          ConversationError,
        );

        if (shouldDelete) {
          expect(deleteLocally).toHaveBeenCalledWith(conversation.qualifiedId, false);
          expect(deleteFromDb).toHaveBeenCalledWith(conversation.id);
          expect(wipeMLS).toHaveBeenCalledWith(conversation);
          expect(repository['conversationState'].findConversation(conversation.qualifiedId)).toBeUndefined();
        } else {
          expect(deleteLocally).not.toHaveBeenCalled();
          expect(deleteFromDb).not.toHaveBeenCalled();
          expect(wipeMLS).not.toHaveBeenCalled();
          expect(repository['conversationState'].findConversation(conversation.qualifiedId)).toBe(conversation);
        }
      },
    );
  });

  describe('deleteConversationLocally', () => {
    it('returns to the meeting list when the open meeting chat is deleted', async () => {
      const repository = requireValueForTest(testFactory.conversation_repository);
      const conversation = _generateConversation({
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      await repository['saveConversation'](conversation);
      repository['conversationState'].activeConversation(conversation);
      vi.spyOn(repository['conversationService'], 'deleteConversationFromDb').mockResolvedValue(conversation.id);
      vi.spyOn(repository['conversationService'], 'wipeMLSCapableConversation').mockResolvedValue(undefined);
      vi.spyOn(repository['callingRepository'], 'leaveCall').mockImplementation(noop);
      const publish = vi.spyOn(amplify, 'publish');

      await repository.deleteConversationLocally(conversation.qualifiedId, true);

      expect(window.location.hash).toBe('#/meetings');
      expect(publish).not.toHaveBeenCalledWith(WebAppEvents.CONVERSATION.SHOW, expect.anything(), expect.anything());
    });
  });

  describe('saveMeetingConversationFromBackend', () => {
    it('updates the name of an already-loaded meeting conversation', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const qualifiedId = {id: createUuid(), domain: 'test.wire.link'};
      const existing = _generateConversation({
        id: qualifiedId,
        name: 'Old meeting title',
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      await conversationRepository['saveConversation'](existing);

      vi.spyOn(conversationRepository, 'updateParticipatingUserEntities').mockResolvedValue(existing);

      const backendConversation = generateAPIConversation({
        id: qualifiedId,
        name: 'Updated meeting title',
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });

      const result = await conversationRepository.saveMeetingConversationFromBackend(
        backendConversation as unknown as ValidatedMeetingConversation,
      );

      expect(result.isOk).toBe(true);
      const stored = requireValueForTest(conversationRepository['conversationState'].findConversation(qualifiedId));
      expect(stored.name()).toBe('Updated meeting title');
      expect(stored.display_name()).toBe('Updated meeting title');
    });

    it('preserves guest status when updating the meeting title', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const qualifiedId = {id: createUuid(), domain: 'test.wire.link'};
      const existing = _generateConversation({
        id: qualifiedId,
        name: 'Old meeting title',
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING, team_id: 'other-team'},
      });
      existing.isGuest(true);
      await conversationRepository['saveConversation'](existing);

      vi.spyOn(conversationRepository, 'updateParticipatingUserEntities').mockResolvedValue(existing);

      const backendConversation = generateAPIConversation({
        id: qualifiedId,
        name: 'Updated meeting title',
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });

      const result = await conversationRepository.saveMeetingConversationFromBackend(
        backendConversation as unknown as ValidatedMeetingConversation,
      );

      expect(result.isOk).toBe(true);
      const stored = requireValueForTest(conversationRepository['conversationState'].findConversation(qualifiedId));
      expect(stored.name()).toBe('Updated meeting title');
      expect(stored.isGuest()).toBe(true);
    });

    it('preserves loaded messages and local state when updating the meeting title', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const qualifiedId = {id: createUuid(), domain: 'test.wire.link'};
      const message = new ContentMessage(createUuid(), translateForTest);
      message.id = createUuid();

      const existing = _generateConversation({
        id: qualifiedId,
        name: 'Old meeting title',
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      existing.addMessage(message);
      existing.archivedState(true);
      existing.archivedTimestamp(123456789);
      existing.last_read_timestamp(987654321);
      existing.verification_state(ConversationVerificationState.VERIFIED);
      existing.readOnlyState(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS);

      await conversationRepository['saveConversation'](existing);

      vi.spyOn(conversationRepository, 'updateParticipatingUserEntities').mockResolvedValue(existing);

      const backendConversation = generateAPIConversation({
        id: qualifiedId,
        name: 'Updated meeting title',
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });

      const result = await conversationRepository.saveMeetingConversationFromBackend(
        backendConversation as unknown as ValidatedMeetingConversation,
      );

      expect(result.isOk).toBe(true);
      const stored = requireValueForTest(conversationRepository['conversationState'].findConversation(qualifiedId));
      expect(stored.name()).toBe('Updated meeting title');
      expect(stored.display_name()).toBe('Updated meeting title');
      expect(stored.messages_unordered()).toHaveLength(1);
      expect(stored.messages_unordered()[0].id).toBe(message.id);
      expect(stored.archivedState()).toBe(true);
      expect(stored.archivedTimestamp()).toBe(123456789);
      expect(stored.last_read_timestamp()).toBe(987654321);
      expect(stored.verification_state()).toBe(ConversationVerificationState.VERIFIED);
      expect(stored.readOnlyState()).toBe(CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS);
    });

    it('preserves existing title and add permission when the update payload omits those fields', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const qualifiedId = {id: createUuid(), domain: 'test.wire.link'};
      const existing = _generateConversation({
        id: qualifiedId,
        name: 'Existing meeting title',
        overwites: {
          group_conv_type: GROUP_CONVERSATION_TYPE.MEETING,
          add_permission: ADD_PERMISSION.EVERYONE,
        },
      });
      existing.conversationModerator(ADD_PERMISSION.EVERYONE);
      await conversationRepository['saveConversation'](existing);

      vi.spyOn(conversationRepository, 'updateParticipatingUserEntities').mockResolvedValue(existing);

      const backendConversation = generateAPIConversation({
        id: qualifiedId,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
      });
      delete backendConversation.name;
      delete backendConversation.add_permission;

      const result = await conversationRepository.saveMeetingConversationFromBackend(
        backendConversation as unknown as ValidatedMeetingConversation,
      );

      expect(result.isOk).toBe(true);
      const stored = requireValueForTest(conversationRepository['conversationState'].findConversation(qualifiedId));
      expect(stored.name()).toBe('Existing meeting title');
      expect(stored.conversationModerator()).toBe(ADD_PERMISSION.EVERYONE);
    });
  });

  describe('filtered_conversations', () => {
    it('should not contain the self conversation', () => {
      const self_conversation_et = _generateConversation({type: CONVERSATION_TYPE.SELF});

      return testFactory.conversation_repository['saveConversation'](self_conversation_et).then(() => {
        expect(
          _findConversation(
            self_conversation_et,
            testFactory.conversation_repository['conversationState'].conversations,
          ),
        ).not.toBeUndefined();

        expect(
          _findConversation(
            self_conversation_et,
            testFactory.conversation_repository['conversationState'].filteredConversations,
          ),
        ).toBeUndefined();
      });
    });

    it('should contain blocked conversations', () => {
      const blocked_conversation_et = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        status: ConnectionStatus.BLOCKED,
      });

      return testFactory.conversation_repository['saveConversation'](blocked_conversation_et).then(() => {
        expect(
          _findConversation(
            blocked_conversation_et,
            testFactory.conversation_repository['conversationState'].conversations,
          ),
        ).not.toBeUndefined();

        expect(
          _findConversation(
            blocked_conversation_et,
            testFactory.conversation_repository['conversationState'].filteredConversations,
          ),
        ).toEqual(blocked_conversation_et);
      });
    });

    it('should not contain the conversation for a cancelled connection request', () => {
      const cancelled_conversation_et = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        status: ConnectionStatus.CANCELLED,
      });

      return testFactory.conversation_repository['saveConversation'](cancelled_conversation_et).then(() => {
        expect(
          _findConversation(
            cancelled_conversation_et,
            testFactory.conversation_repository['conversationState'].conversations,
          ),
        ).not.toBeUndefined();

        expect(
          _findConversation(
            cancelled_conversation_et,
            testFactory.conversation_repository['conversationState'].filteredConversations,
          ),
        ).toBeUndefined();
      });
    });

    it('should not contain the conversation for a pending connection request', () => {
      const pending_conversation_et = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        status: ConnectionStatus.PENDING,
      });

      return testFactory.conversation_repository['saveConversation'](pending_conversation_et).then(() => {
        expect(
          _findConversation(
            pending_conversation_et,
            testFactory.conversation_repository['conversationState'].conversations,
          ),
        ).not.toBeUndefined();

        expect(
          _findConversation(
            pending_conversation_et,
            testFactory.conversation_repository['conversationState'].filteredConversations,
          ),
        ).toBeUndefined();
      });
    });
  });

  describe('init1to1Conversation', () => {
    it('just returns a conversation if id of the other user cannot be found', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);

      const conversation = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
      });

      const conversationEntity = await conversationRepository.init1to1Conversation(conversation, true);
      expect(conversationEntity).toEqual(conversation);
    });

    it('returns a conversation if we fail when fetching other users supported protocols', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);

      userRepository['userState'].users.push(otherUser);

      const conversation = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
      });

      const connection = new ConnectionEntity();
      conversation.connection(connection);
      connection.conversationId = conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);

      vi.spyOn(userRepository['userService'], 'getUserSupportedProtocols').mockRejectedValueOnce(new Error('error'));

      const conversationEntity = await conversationRepository.init1to1Conversation(conversation, true);
      expect(conversationEntity).toEqual(conversation);
    });

    it('returns a proteus conversation even if both users support mls but the user was deleted on backend', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-af03f38416', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.isDeleted = true;

      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);

      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a870-9ffbe924b2d1', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValueOnce(selfUser);

      const proteus1to1Conversation = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
      });

      const connection = new ConnectionEntity();
      proteus1to1Conversation.connection(connection);
      connection.conversationId = proteus1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation');

      const conversationEntity = await conversationRepository.init1to1Conversation(proteus1to1Conversation, true);
      expect(conversationEntity).toEqual(proteus1to1Conversation);
      expect(conversationRepository['conversationService'].getMLS1to1Conversation).not.toHaveBeenCalled();
    });

    it('returns a selected proteus 1:1 conversation with a team member even if there are multiple conversations with the same user', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);

      const teamId = 'teamId';
      const domain = 'test-domain';

      const otherUserId = {id: 'f718411c-3833-479d-bd80-af03f38416', domain};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.teamId = teamId;

      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);

      conversationRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da91a-a495-47a870-9ffbe924b2d1', domain};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.teamId = teamId;
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const proteus1to1Conversation = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        users: [otherUser],
        overwites: {team_id: teamId, domain},
      });

      const proteus1to1Conversation2 = _generateConversation({
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        users: [otherUser],
        overwites: {team_id: teamId, domain},
      });

      conversationRepository['conversationState'].conversations.push(proteus1to1Conversation, proteus1to1Conversation2);

      const conversationEntity = await conversationRepository.init1to1Conversation(proteus1to1Conversation2, true);
      expect(conversationEntity).toEqual(proteus1to1Conversation2);
    });

    it('just returns a proteus conversation with a bot/service', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-1733-479d-bd80-af03f38416', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.isService = true;
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);

      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a417-47a870-9ffbe924b2d1', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValueOnce(selfUser);

      const proteus1to1Conversation = _generateConversation({
        type: CONVERSATION_TYPE.REGULAR,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        overwites: {team_id: 'teamId'},
      });

      proteus1to1Conversation.participating_user_ids([otherUserId]);
      proteus1to1Conversation.participating_user_ets([otherUser]);

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation');

      const conversationEntity = await conversationRepository.init1to1Conversation(proteus1to1Conversation, true);
      expect(conversationEntity).toEqual(proteus1to1Conversation);
    });
  });

  describe('resolve1To1Conversation', () => {
    let selfSupportedProtocolsSpy: MockInstance | undefined;

    beforeEach(() => {
      testFactory.conversation_repository['conversationState'].conversations([]);
      testFactory.conversation_repository['userState'].users([]);
      testFactory.conversation_repository['initiatingMlsConversationQualifiedIds'] = [];

      vi.clearAllMocks();

      const conversationRepository = testFactory.conversation_repository;
      const selfRepository = testFactory.self_repository;
      assertNotNullOrUndefined(conversationRepository);
      assertNotNullOrUndefined(selfRepository);

      selfSupportedProtocolsSpy = vi.spyOn(selfRepository, 'getSelfSupportedProtocols').mockImplementation(async () => {
        return conversationRepository['userState'].self()?.supportedProtocols() ?? [];
      });
    });

    afterEach(() => {
      selfSupportedProtocolsSpy?.mockRestore();
      selfSupportedProtocolsSpy = undefined;
    });

    beforeEach(() => {
      vi.spyOn(requireValueForTest(testFactory.conversation_repository), 'saveConversation').mockImplementation(
        (conversation: Conversation) => {
          testFactory.conversation_repository['conversationState'].conversations.push(conversation);
          return Promise.resolve(conversation);
        },
      );
    });

    it('finds an existing 1:1 conversation within a team', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const team1to1Conversation: Partial<ConversationDatabaseData> = {
        access: [CONVERSATION_ACCESS.INVITE],
        creator: '109da9ca-a495-47a8-ac70-9ffbe924b2d0',
        domain: 'test-domain',
        id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e',
        members: {
          others: [{id: 'f718410c-3833-479d-bd80-a5df03f38414', status: 0}],
          self: {
            hidden: false,
            hidden_ref: null,
            id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0',
            otr_archived: false,
            otr_archived_ref: null,
            otr_muted_ref: null,
            otr_muted_status: 0,
            service: null,
            status_ref: '0.0',
            status_time: '1970-01-01T00:00:00.000Z',
          },
        },
        name: '',
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        team: 'cf162e22-20b8-4533-a5ab-d3f5dde39d2c',
        type: 0,
      };

      const [newConversationEntity] = ConversationMapper.mapConversations(
        [team1to1Conversation as ConversationDatabaseData],
        1,
        translateForTest,
      );
      conversationRepository['conversationState'].conversations.push(newConversationEntity);

      const teamId = team1to1Conversation.team;
      const teamMemberId = team1to1Conversation.members?.others[0].id;
      assertNotNullOrUndefined(teamMemberId);
      const userEntity = new User(teamMemberId, 'test-domain', translateForTest);

      const selfUser = generateUser();
      selfUser.teamId = teamId;
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);
      userEntity.teamId = teamId;
      userEntity.isTeamMember(true);
      userEntity.teamId = teamId;
      userEntity.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);

      userRepository['userState'].users.push(userEntity);

      selfUser.teamId = teamId;
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);

      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const conversationEntity = await conversationRepository.resolve1To1Conversation(userEntity.qualifiedId);

      expect(conversationEntity).toBe(newConversationEntity);
    });

    it('returns proteus 1:1 conversation if one of the users does not support mls', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const proteus1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
      }) as BackendConversation;

      const connection = new ConnectionEntity();
      connection.userId = otherUserId;
      connection.status(ConnectionStatus.ACCEPTED);
      connection.conversationId = proteus1to1ConversationResponse.qualified_id;
      otherUser.connection(connection);

      const [proteus1to1Conversation] = conversationRepository.mapConversations([proteus1to1ConversationResponse]);

      vi.spyOn(conversationRepository['conversationService'], 'removeConversationFromBlacklist');
      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        proteus1to1ConversationResponse,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(proteus1to1Conversation.serialize());
      expect(conversationEntity?.readOnlyState()).toEqual(null);
      expect(conversationRepository['conversationService'].removeConversationFromBlacklist).toHaveBeenCalledWith(
        conversationEntity?.qualifiedId,
      );
    });

    it('returns proteus 1:1 conversation and marks it as readonly if the other user does not support proteus', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const proteus1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
      }) as BackendConversation;

      const connection = new ConnectionEntity();
      connection.status(ConnectionStatus.ACCEPTED);
      connection.userId = otherUserId;
      connection.conversationId = proteus1to1ConversationResponse.qualified_id;
      otherUser.connection(connection);

      vi.spyOn(conversationRepository['conversationService'], 'blacklistConversation');
      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        proteus1to1ConversationResponse,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.readOnlyState()).toEqual(
        CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_SELF_UNSUPPORTED_MLS,
      );
      expect(conversationRepository['conversationService'].blacklistConversation).toHaveBeenCalledWith(
        conversationEntity?.qualifiedId,
      );
    });

    it('returns established mls 1:1 conversation if both users support mls', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId', others: [otherUserId.id], qualified_others: [otherUserId]},
      }) as BackendMLSConversation;

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: mls1to1ConversationResponse,
      });

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        true,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
    });

    it('fetches the canonical MLS 1:1 when only a migrated team group with an attached connection is known locally', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);
      const otherUserId = {id: 'other-user', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUser = new User('self-user', 'test-domain', translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const legacy = new Conversation('legacy-team-group', 'test-domain', CONVERSATION_PROTOCOL.MLS, translateForTest);
      legacy.teamId = 'team-id';
      legacy.groupId = 'legacy-group-id';
      legacy.participating_user_ids([otherUserId]);
      const connection = new ConnectionEntity();
      connection.userId = otherUserId;
      legacy.connection(connection);
      conversationRepository['conversationState'].conversations([legacy]);

      const canonical = generateAPIConversation({
        id: {id: 'canonical-one-to-one', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'canonical-group-id', qualified_others: [otherUserId]},
      }) as BackendMLSConversation;
      const fetchCanonical = vi
        .spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation')
        .mockResolvedValueOnce({conversation: canonical});
      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValue(true);
      const moveEvents = vi.spyOn(conversationRepository['eventService'], 'moveEventsToConversation');
      const blacklist = vi.spyOn(conversationRepository['conversationService'], 'blacklistConversation');

      const resolved = await conversationRepository.resolve1To1Conversation(otherUserId);

      expect(resolved?.qualifiedId).toEqual(canonical.qualified_id);
      expect(fetchCanonical).toHaveBeenCalledWith(otherUserId);
      expect(conversationRepository['conversationState'].findConversation(legacy.qualifiedId)).toBe(legacy);
      expect(moveEvents).not.toHaveBeenCalled();
      expect(blacklist).not.toHaveBeenCalled();
    });

    it('replaces proteus 1:1 with mls 1:1 and preserves unread messages', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const mockedGroupId = 'groupId';

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId', archived_state: false, muted_state: NOTIFICATION_STATE.NOTHING},
      }) as BackendMLSConversation;

      const proteus1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b123e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        overwites: {archived_state: true, muted_state: NOTIFICATION_STATE.EVERYTHING},
      }) as BackendMLSConversation;

      const [mls1to1Conversation, proteus1to1Conversation] = conversationRepository.mapConversations([
        mls1to1ConversationResponse,
        proteus1to1ConversationResponse,
      ]);

      const lastReadTimestamp = 1_700_000_000_000;
      proteus1to1Conversation.last_read_timestamp(lastReadTimestamp);
      proteus1to1Conversation.last_event_timestamp(lastReadTimestamp + 1000);
      const storedMessages = await Promise.all(
        [lastReadTimestamp, lastReadTimestamp + 1000].map(timestamp => {
          return conversationRepository['eventService'].saveEvent(
            createMessageAddEvent({
              text: 'Message before migration',
              overrides: {
                conversation: proteus1to1Conversation.id,
                qualified_conversation: proteus1to1Conversation.qualifiedId,
                from: otherUser.id,
                time: new Date(timestamp).toISOString(),
              },
            }),
          );
        }),
      );

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;

      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);
      proteus1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation, proteus1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: mls1to1ConversationResponse,
      });
      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const establishedMls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: mockedGroupId,
          epoch: 1,
          qualified_others: [otherUserId],
          members: {
            others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
            self: {},
          } as any,
        },
      }) as BackendMLSConversation;

      vi.spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation').mockResolvedValueOnce(
        establishedMls1to1ConversationResponse,
      );

      vi.spyOn(conversationRepository['eventService'], 'moveEventsToConversation');
      vi.spyOn(conversationRepository['conversationState'], 'activeConversation').mockReturnValueOnce(
        proteus1to1Conversation,
      );
      vi.spyOn(conversationRepository['conversationService'], 'deleteConversationFromDb');
      vi.spyOn(conversationRepository['conversationService'], 'blacklistConversation');
      vi.spyOn(conversationRepository['eventRepository'], 'injectEvent').mockResolvedValueOnce(undefined);

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationRepository['eventService'].moveEventsToConversation).toHaveBeenCalledWith(
        proteus1to1Conversation.qualifiedId,
        mls1to1Conversation.qualifiedId,
      );

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());

      //Local properties were migrated from proteus to mls conversation
      expect(conversationEntity?.serialize().archived_state).toEqual(proteus1to1Conversation.archivedState());
      expect(conversationEntity?.serialize().muted_state).toEqual(proteus1to1Conversation.mutedState());
      expect(conversationEntity?.last_read_timestamp()).toBe(lastReadTimestamp);
      expect(
        conversationEntity?.unreadState().allMessages.map(message => {
          return message.id;
        }),
      ).toEqual([storedMessages[1].id]);

      //proteus conversation was deleted from the local store
      expect(conversationRepository['conversationService'].deleteConversationFromDb).toHaveBeenCalledWith(
        proteus1to1Conversation.id,
      );
      expect(conversationRepository['conversationService'].blacklistConversation).toHaveBeenCalledWith(
        proteus1to1Conversation.qualifiedId,
      );
      expect(getCoreConversationServiceForTest().establishMLS1to1Conversation).toHaveBeenCalled();
      expect(conversationRepository['eventRepository'].injectEvent).not.toHaveBeenCalled();
      expect(conversationRepository['conversationState'].conversations()).not.toEqual(
        expect.arrayContaining([proteus1to1Conversation]),
      );
    });

    it("establishes MLS 1:1 conversation if it's not yet established", async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);
      const mockedGroupId = 'groupId';
      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const mockSelfClientId = 'client-id';
      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: mockedGroupId},
      }) as BackendMLSConversation;

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: mls1to1ConversationResponse,
      });
      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const establishedMls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: mockedGroupId,
          epoch: 1,
          qualified_others: [otherUserId],
          members: {
            others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
            self: {},
          } as any,
        },
      }) as BackendMLSConversation;

      vi.spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation').mockResolvedValueOnce(
        establishedMls1to1ConversationResponse,
      );

      Object.defineProperty(container.resolve(Core), 'clientId', {
        get: vi.fn(() => {
          return mockSelfClientId;
        }),
        configurable: true,
      });

      const [mls1to1Conversation] = conversationRepository.mapConversations([establishedMls1to1ConversationResponse]);

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(getCoreConversationServiceForTest().establishMLS1to1Conversation).toHaveBeenCalledWith(
        mockedGroupId,
        {client: mockSelfClientId, user: selfUserId},
        otherUserId,
      );
      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
    });

    it('establishes MLS 1:1 conversation between team members', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);
      const teamId = 'team-id';
      const mockedGroupId = 'groupId';

      const otherUserId = {id: 'f71840c-3833-479d-bd80-a5dk03f38414', domain: 'testt-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.teamId = teamId;
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495asd47a8-ac70-9kfbe924b2d0', domain: 'testt-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.teamId = teamId;

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: mockedGroupId},
      }) as BackendMLSConversation;

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: mls1to1ConversationResponse,
      });

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const establishedMls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: mockedGroupId,
          epoch: 1,
          qualified_others: [otherUserId],
          members: {
            others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
            self: {},
          } as any,
        },
      }) as BackendMLSConversation;

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: establishedMls1to1ConversationResponse,
      });
      vi.spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation').mockResolvedValueOnce(
        establishedMls1to1ConversationResponse,
      );

      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValueOnce(selfUser);

      await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(getCoreConversationServiceForTest().establishMLS1to1Conversation).toHaveBeenCalled();
    });

    it("establishes MLS 1:1 conversation if it's a team-owned 1:1 conversation only if it was already established on backend", async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);
      const teamId = 'team-id';
      const mockedGroupId = 'groupId';

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03aa8414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbeaa4b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      selfUser.teamId = teamId;
      otherUser.teamId = teamId;

      const establishedMls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: mockedGroupId,
          epoch: 1,
          qualified_others: [otherUserId],
          members: {
            others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
            self: {},
          } as any,
        },
      }) as BackendMLSConversation;

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: establishedMls1to1ConversationResponse,
      });
      vi.spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation').mockResolvedValueOnce(
        establishedMls1to1ConversationResponse,
      );

      const [mls1to1Conversation] = conversationRepository.mapConversations([establishedMls1to1ConversationResponse]);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
      expect(getCoreConversationServiceForTest().establishMLS1to1Conversation).toHaveBeenCalled();
    });

    it('returns established mls 1:1 conversation if conversation exists locally even when proteus is choosen.', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId'},
      }) as BackendMLSConversation;

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        true,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
    });

    it('marks mls 1:1 conversation as read-only if the other user does not support mls and mls 1:1 was never established', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId'},
      }) as BackendMLSConversation;

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
      expect(conversationEntity?.readOnlyState()).toEqual(
        CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_OTHER_UNSUPPORTED_MLS,
      );
    });

    it('marks mls 1:1 conversation as read-only if both users support mls but the other user has no keys available', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'a718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '1a9da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '0aab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId'},
      }) as BackendMLSConversation;

      const noKeysError = new ClientMLSError(ClientMLSErrorLabel.NO_KEY_PACKAGES_AVAILABLE);

      vi.spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation').mockRejectedValueOnce(noKeysError);

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
      expect(conversationEntity?.readOnlyState()).toEqual(
        CONVERSATION_READONLY_STATE.READONLY_ONE_TO_ONE_NO_KEY_PACKAGES,
      );
    });

    it('deos not mark mls 1:1 conversation as read-only if the other user does not support mls but mls 1:1 was already established', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: 'groupId'},
      }) as BackendMLSConversation;

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        true,
      );

      const conversationEntity = await conversationRepository.resolve1To1Conversation(otherUser.qualifiedId);

      expect(conversationEntity?.serialize()).toEqual(mls1to1Conversation.serialize());
      expect(conversationEntity?.readOnlyState()).toEqual(null);
    });

    it('re-evaluates 1:1 conversation with user after their supported protocols are updated', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);
      const mockedGroupId = 'groupId';
      const currentRepositoryConfiguration = ConversationRepository.CONFIG;

      vi.spyOn(ConversationRepository, 'CONFIG', 'get').mockReturnValue({
        ...currentRepositoryConfiguration,
        ESTABLISH_MLS_GROUP_AFTER_CONNECTION_IS_ACCEPTED_DELAY: 0,
      });

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      userRepository['userState'].users.push(otherUser);

      const mockSelfClientId = 'client-id';
      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const mls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {group_id: mockedGroupId},
      }) as BackendMLSConversation;

      const [mls1to1Conversation] = conversationRepository.mapConversations([mls1to1ConversationResponse]);

      const connection = new ConnectionEntity();
      connection.conversationId = mls1to1Conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);
      mls1to1Conversation.connection(connection);

      conversationRepository['conversationState'].conversations.push(mls1to1Conversation);

      vi.spyOn(conversationRepository['conversationService'], 'getMLS1to1Conversation').mockResolvedValueOnce({
        conversation: mls1to1ConversationResponse,
      });

      vi.spyOn(conversationRepository['conversationService'], 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(
        false,
      );

      const establishedMls1to1ConversationResponse = generateAPIConversation({
        id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: mockedGroupId,
          epoch: 1,
          qualified_others: [otherUserId],
          members: {
            others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
          } as any,
        },
      }) as BackendMLSConversation;

      const establishMLS1to1ConversationSpy = vi
        .spyOn(getCoreConversationServiceForTest(), 'establishMLS1to1Conversation')
        .mockResolvedValueOnce(establishedMls1to1ConversationResponse);

      Object.defineProperty(container.resolve(Core), 'clientId', {
        get: vi.fn(() => {
          return mockSelfClientId;
        }),
        configurable: true,
      });

      const resolve1To1ConversationSpy = vi.spyOn(conversationRepository, 'resolve1To1Conversation');

      userRepository.emit('supportedProtocolsUpdated', {
        user: otherUser,
        supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      });

      await expectFireAndForgetInvokerErrorsForTest(conversationRepository['fireAndForgetInvoker']);

      expect(resolve1To1ConversationSpy).toHaveBeenCalledWith(otherUser.qualifiedId, {isLiveUpdate: true});
      expect(establishMLS1to1ConversationSpy).toHaveBeenCalledWith(
        mockedGroupId,
        {client: mockSelfClientId, user: selfUserId},
        otherUserId,
      );
      expect(mls1to1Conversation.epoch).toBe(1);
    });

    it('does not re-evaluates 1:1 conversation with user after their supported protocols are updated if conversation did not exist before', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);

      vi.spyOn(conversationRepository, 'resolve1To1Conversation');

      conversationRepository['conversationState'].conversations([]);

      userRepository.emit('supportedProtocolsUpdated', {
        user: otherUser,
        supportedProtocols: [CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS],
      });

      await waitFor(() => {
        expect(conversationRepository.resolve1To1Conversation).not.toHaveBeenCalled();
      });
    });
  });

  describe('create1to1ConversationWithService', () => {
    it('creates a 1:1 conversation with a service', async () => {
      const [conversationRepository, {conversationService}] = buildConversationRepository(translateForTest);

      const serviceId = 'service-id';
      const providerId = 'provider-id';

      const createdConversation = new Conversation('id', 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      const memberJoinEvent: ConversationMemberJoinEvent = {
        conversation: conversation_et.id,
        data: {
          user_ids: ['9028624e-bfef-490a-ba61-01683f5ccc83'],
        },
        from: 'd5a39ffb-6ce3-4cc8-9048-0e15d031b4c5',
        time: '2015-04-27T11:42:31.475Z',
        type: CONVERSATION_EVENT.MEMBER_JOIN,
      };

      vi.spyOn(conversationRepository, 'createGroupConversation').mockResolvedValueOnce(createdConversation);
      vi.spyOn(conversationService, 'postBots').mockResolvedValueOnce(memberJoinEvent);

      await conversationRepository.create1to1ConversationWithService({providerId, serviceId});

      expect(conversationRepository.createGroupConversation).toHaveBeenCalled();
    });

    it('deletes the conversation when adding a service failed', async () => {
      const [conversationRepository, {teamState, conversationService}] = buildConversationRepository(translateForTest);

      const serviceId = 'service-id';
      const providerId = 'provider-id';

      const teamId = createUuid();

      teamState.team({id: teamId} as any);

      const createdConversation = new Conversation('id', 'domain', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

      vi.spyOn(conversationRepository, 'createGroupConversation').mockResolvedValueOnce(createdConversation);
      vi.spyOn(conversationService, 'postBots').mockRejectedValueOnce(new Error(''));

      await expect(async () => {
        await conversationRepository.create1to1ConversationWithService({providerId, serviceId});
        expect(conversationRepository.createGroupConversation).toHaveBeenCalled();
        expect(conversationRepository.deleteConversation).toHaveBeenCalledWith(createdConversation);
      }).rejects.toThrow();
    });
  });

  describe('mapConnections', () => {
    it("maps a connection to connection request placeholder for 1:1 conversation when there's an outgoing connection request", async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const userRepository = requireValueForTest(testFactory.user_repository);

      const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df03f38414', domain: 'test-domain'};
      const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
      otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
      userRepository['userState'].users.push(otherUser);

      const selfUserId = {id: '109da9ca-a495-47a8-ac70-9ffbe924b2d0', domain: 'test-domain'};
      const selfUser = new User(selfUserId.id, selfUserId.domain, translateForTest);
      selfUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const conversation = _generateConversation({type: CONVERSATION_TYPE.ONE_TO_ONE});
      conversationRepository['conversationState'].conversations.push(conversation);

      const connection = new ConnectionEntity();
      connection.status(ConnectionStatus.SENT);
      connection.conversationId = conversation.qualifiedId;
      connection.userId = otherUserId;
      otherUser.connection(connection);

      vi.spyOn(conversationRepository['conversationService'], 'removeConversationFromBlacklist');

      await conversationRepository.init1To1Conversations([connection], [conversation]);
      expect(conversation.type()).toEqual(CONVERSATION_TYPE.CONNECT);

      const resolvedConversation = await conversationRepository.resolve1To1Conversation(otherUserId);
      expect(resolvedConversation).toBe(conversation);
      expect(resolvedConversation?.type()).toEqual(CONVERSATION_TYPE.CONNECT);
    });
  });

  describe('getGroupsByName', () => {
    beforeEach(() => {
      const group_a = _generateConversation();
      group_a.name('Web Dudes');

      const group_b = _generateConversation();
      group_b.name('René, Benny, Gregor, Lipis');

      const group_c = _generateConversation();
      self_user_et = new User('id', null as unknown as string, translateForTest);
      self_user_et.name('John');
      group_c.participating_user_ets.push(self_user_et);

      const group_cleared = _generateConversation();
      group_cleared.name('Cleared');
      group_cleared.last_event_timestamp(Date.now() - 1000);
      group_cleared.setTimestamp(Date.now(), Conversation.TIMESTAMP_TYPE.CLEARED);

      const group_removed = _generateConversation();
      group_removed.name('Removed');
      group_removed.last_event_timestamp(Date.now() - 1000);
      group_removed.setTimestamp(Date.now(), Conversation.TIMESTAMP_TYPE.CLEARED);
      group_removed.status(ConversationStatus.PAST_MEMBER);

      return Promise.all([
        testFactory.conversation_repository['saveConversation'](group_a),
        testFactory.conversation_repository['saveConversation'](group_b),
        testFactory.conversation_repository['saveConversation'](group_c),
        testFactory.conversation_repository['saveConversation'](group_cleared),
      ]);
    });

    it('should return expected matches', () => {
      let result = testFactory.conversation_repository.getGroupsByName('Web Dudes', false);

      expect(result.length).toBe(1);

      result = testFactory.conversation_repository.getGroupsByName('Dudes', false);

      expect(result.length).toBe(1);

      result = testFactory.conversation_repository.getGroupsByName('e', false);

      expect(result.length).toBe(4);

      result = testFactory.conversation_repository.getGroupsByName('Rene', false);

      expect(result.length).toBe(1);

      result = testFactory.conversation_repository.getGroupsByName('John', false);

      expect(result.length).toBe(1);
    });

    it('should return a cleared group with the user still being member of it', () => {
      const result = testFactory.conversation_repository.getGroupsByName('Cleared', false);

      expect(result.length).toBe(1);
    });

    it('should not return a cleared group that the user left', () => {
      const result = testFactory.conversation_repository.getGroupsByName('Removed', false);

      expect(result.length).toBe(0);
    });
  });

  describe('getPrecedingMessages', () => {
    it.each([
      {messageTimestampMilliseconds: 0, expectedUpperBoundMilliseconds: 101},
      {messageTimestampMilliseconds: Number.NaN, expectedUpperBoundMilliseconds: 101},
      {messageTimestampMilliseconds: -1, expectedUpperBoundMilliseconds: -1},
      {messageTimestampMilliseconds: 1, expectedUpperBoundMilliseconds: 1},
    ])('preserves pagination fallback for timestamp $messageTimestampMilliseconds', async options => {
      const {messageTimestampMilliseconds, expectedUpperBoundMilliseconds} = options;
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversation = new Conversation(
        'pagination-conversation',
        '',
        CONVERSATION_PROTOCOL.PROTEUS,
        translateForTest,
      );
      const message = new ContentMessage('pagination-message', translateForTest);
      message.timestamp(messageTimestampMilliseconds);
      vi.spyOn(conversation, 'getOldestMessageWithTimestamp').mockReturnValue(message);
      vi.spyOn(conversation, 'getLatestTimestamp').mockReturnValue(100);
      const eventRepository = requireValueForTest(testFactory.event_repository);
      const loadPrecedingEvents = vi.spyOn(eventRepository.eventService, 'loadPrecedingEvents').mockResolvedValue([]);

      try {
        await conversationRepository.getPrecedingMessages(conversation);

        expect(loadPrecedingEvents).toHaveBeenCalledWith(
          conversation.id,
          new Date(0),
          new Date(expectedUpperBoundMilliseconds),
          Config.getConfig().MESSAGES_FETCH_LIMIT,
        );
        expect(conversation.isLoadingMessages()).toBe(false);
      } finally {
        loadPrecedingEvents.mockRestore();
      }
    });

    it('gets messages which are not broken by design', async () => {
      vi.spyOn(testFactory.user_repository, 'getUserById').mockReturnValue(
        Promise.resolve(new User('id', null as unknown as string, translateForTest)),
      );
      const selfUser = generateUser();
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

      const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const messageWithoutTime = {
        conversation: `${conversation.id}`,
        data: {content: 'Hello World :)', nonce: 'aeac8355-739b-4dfc-a119-891a52c6a8dc'},
        from: '532af01e-1e24-4366-aacf-33b67d4ee376',
        id: 'aeac8355-739b-4dfc-a119-891a52c6a8dc',
        type: 'conversation.message-add',
      };
      const messageWithTime = {
        conversation: `${conversation.id}`,
        data: {content: 'Fifth message', nonce: '5a8cd79a-82bb-49ca-a59e-9a8e76df77fb', previews: [] as any[]},
        from: '8b497692-7a38-4a5d-8287-e3d1006577d6',
        id: '5a8cd79a-82bb-49ca-a59e-9a8e76df77fb',
        time: '2016-08-04T13:28:33.389Z',
        type: 'conversation.message-add',
      };

      const bad_message_key = `${conversation.id}@${messageWithoutTime.from}@NaN`;
      /**
       * The 'events' table uses auto-incremented inbound keys, so there is no need to define a key, when saving a record.
       *  - With Dexie 2.x, specifying a key when saving a record with an auto-inc. inbound key results in an error: "Data provided to an operation does not meet requirements"
       *  - With Dexie 3.x, specifying a key when saving a record with an auto-inc. inbound key just fails silently
       */
      await storage_service.save(StorageSchemata.OBJECT_STORE.EVENTS, bad_message_key, messageWithoutTime);
      await storage_service.save(StorageSchemata.OBJECT_STORE.EVENTS, undefined as unknown as string, messageWithTime);
      const loadedEvents = await testFactory.conversation_repository.getPrecedingMessages(conversation);

      expect(loadedEvents.length).toBe(1);
      expect(loadedEvents[0].id).toBe(messageWithTime.id);
    });
  });

  describe('clearConversation', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    beforeEach(() => {
      vi.useFakeTimers();
    });

    it('clears all the messages from database and local state and re-applies creation message', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const messageRepository = requireValueForTest(testFactory.message_repository);
      const eventRepository = requireValueForTest(testFactory.event_repository);

      const conversationEntity = _generateConversation({type: CONVERSATION_TYPE.REGULAR});
      const selfUser = generateUser();

      conversationEntity.selfUser(selfUser);

      vi.spyOn(eventRepository, 'injectEvent').mockImplementationOnce(vi.fn());
      vi.spyOn(messageRepository, 'updateClearedTimestamp').mockImplementationOnce(vi.fn());
      vi.spyOn(conversationEntity, 'removeMessages').mockImplementationOnce(vi.fn());
      vi.spyOn(conversationRepository['eventService'], 'deleteEvents').mockImplementationOnce(vi.fn());

      const mockedCurrentDate = new Date(1000);
      vi.setSystemTime(mockedCurrentDate);
      await conversationRepository.clearConversation(conversationEntity);

      expect(messageRepository.updateClearedTimestamp).toHaveBeenCalledWith(conversationEntity);
      expect(conversationEntity.removeMessages).toHaveBeenCalled();
      expect(conversationRepository['eventService'].deleteEvents).toHaveBeenCalledWith(
        conversationEntity.id,
        mockedCurrentDate.toISOString(),
      );

      expect(eventRepository.injectEvent).toHaveBeenCalledWith(
        expect.objectContaining({type: CONVERSATION.GROUP_CREATION, conversation: conversationEntity.id}),
        undefined,
      );
    });
  });

  describe('mapConnection', () => {
    let connectionEntity: ConnectionEntity;
    let conversationService: ConversationService;

    beforeEach(() => {
      connectionEntity = new ConnectionEntity();
      connectionEntity.conversationId = conversation_et.qualifiedId;
      connectionEntity.userId = {id: 'id', domain: 'domain'};

      vi.spyOn(testFactory.conversation_repository as any, 'fetchConversationById');
      vi.spyOn(testFactory.user_repository, 'getUserSupportedProtocols').mockResolvedValue([
        CONVERSATION_PROTOCOL.PROTEUS,
      ]);
      vi.spyOn(testFactory.self_repository, 'getSelfSupportedProtocols').mockResolvedValue([
        CONVERSATION_PROTOCOL.PROTEUS,
      ]);
      conversationService = requireValueForTest(testFactory.conversation_repository)['conversationService'];
      vi.spyOn(conversationService, 'getConversationById').mockResolvedValue(
        generateAPIConversation({id: conversation_et.qualifiedId}),
      );
      vi.spyOn(testFactory.user_repository, 'getUsersById').mockReturnValue(Promise.resolve([]));
    });

    it('should map a connection to an existing conversation', () => {
      conversation_et.type(CONVERSATION_TYPE.ONE_TO_ONE);

      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const user = new User('id', 'domain', translateForTest);
      user.connection(connectionEntity);
      connectionEntity.userId = user.qualifiedId;
      conversationRepository['userState'].users.push(user);

      return testFactory.conversation_repository['mapConnection'](connectionEntity).then(
        (_conversation: Conversation) => {
          expect(testFactory.conversation_repository['fetchConversationById']).not.toHaveBeenCalled();
          expect(conversationService.getConversationById).not.toHaveBeenCalled();
          expect(_conversation.connection()).toBe(connectionEntity);
        },
      );
    });

    it('should map a connection to a new conversation', () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const user = new User('id1', 'domain1', translateForTest);
      user.connection(connectionEntity);
      connectionEntity.userId = user.qualifiedId;
      conversationRepository['userState'].users.push(user);

      connectionEntity.status(ConnectionStatus.ACCEPTED);
      conversationRepository['conversationState'].conversations.removeAll();

      return conversationRepository['mapConnection'](connectionEntity).then(_conversation => {
        assertNotNullOrUndefined(_conversation);
        expect(conversationRepository['fetchConversationById']).toHaveBeenCalled();
        expect(conversationService.getConversationById).toHaveBeenCalled();
        expect(_conversation.connection()).toBe(connectionEntity);
      });
    });

    it('should map a cancelled connection to an existing conversation and filter it', () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const user = new User('id', 'domain', translateForTest);
      user.connection(connectionEntity);
      connectionEntity.userId = user.qualifiedId;
      conversationRepository['userState'].users.push(user);

      conversation_et.type(CONVERSATION_TYPE.ONE_TO_ONE);
      connectionEntity.status(ConnectionStatus.CANCELLED);

      return conversationRepository['mapConnection'](connectionEntity).then(_conversation => {
        assertNotNullOrUndefined(_conversation);
        expect(_conversation.connection()).toBe(connectionEntity);
        expect(
          _findConversation(_conversation, conversationRepository['conversationState'].conversations),
        ).not.toBeUndefined();

        expect(
          _findConversation(_conversation, conversationRepository['conversationState'].filteredConversations),
        ).toBeUndefined();
      });
    });
  });

  describe('handleConversationEvent', () => {
    it.each([GenericMessageType.LAST_READ, GenericMessageType.CLEARED, GenericMessageType.HIDDEN])(
      'applies a legacy %s to the cached target without losing its domain',
      async content => {
        const repository = requireValueForTest(testFactory.conversation_repository);
        const target = {id: createUuid(), domain: 'remote.wire.test'};
        const conversation = _generateConversation({id: target});
        await repository['saveConversation'](conversation);
        const selfUser = generateUser();
        const timestamp = Date.now();
        vi.spyOn(repository['userState'], 'self').mockReturnValue(selfUser);
        const fetchConversation = vi.spyOn(repository['conversationService'], 'getConversationById');
        const clearContent = vi.spyOn(repository as any, 'clearConversationContent').mockReturnValue(Promise.resolve());
        const hideMessage = vi.spyOn(repository['messageRepository'], 'deleteMessageById').mockResolvedValue(1);
        const envelope = createMessageAddEvent({
          overrides: {
            from: selfUser.id,
            conversation: selfConversation.id,
            qualified_conversation: selfConversation.qualifiedId,
          },
        });
        const message = GenericMessage.fromObject({
          messageId: createUuid(),
          [content]: {
            conversationId: target.id,
            lastReadTimestamp: timestamp,
            clearedTimestamp: timestamp,
            messageId: 'message-to-hide',
          },
        });
        const decoded = GenericMessage.decode(GenericMessage.encode(message).finish());
        const event = await new CryptographyMapper().mapGenericMessage(decoded, envelope);
        assertNotNullOrUndefined(event);

        await repository['handleConversationEvent'](
          event as Parameters<ConversationRepository['handleConversationEvent']>[0],
        );

        expect(fetchConversation).not.toHaveBeenCalled();
        expect(repository['conversationState'].findConversation(target)).toBe(conversation);
        expect(conversation.qualifiedId).toEqual(target);
        if (content === GenericMessageType.LAST_READ) {
          expect(conversation.last_read_timestamp()).toBe(timestamp);
        } else if (content === GenericMessageType.CLEARED) {
          expect(clearContent).toHaveBeenCalledWith(conversation, timestamp);
        } else {
          expect(hideMessage).toHaveBeenCalledWith(conversation, 'message-to-hide');
        }
      },
    );

    it.each([GenericMessageType.LAST_READ, GenericMessageType.CLEARED, GenericMessageType.HIDDEN])(
      'fetches and caches the qualified target of %s before the group is locally available',
      async content => {
        const repository = requireValueForTest(testFactory.conversation_repository);
        const target = {id: createUuid(), domain: 'remote.wire.test'};
        const deprecatedId = 'deprecated-id-must-not-be-used';
        const selfUser = generateUser();
        const timestamp = Date.now();
        vi.spyOn(repository['userState'], 'self').mockReturnValue(selfUser);
        vi.spyOn(repository['conversationService'], 'loadConversation').mockResolvedValue(undefined);
        const fetchConversation = vi
          .spyOn(repository['conversationService'], 'getConversationById')
          .mockResolvedValue(generateAPIConversation({id: target}));
        vi.spyOn(repository, 'updateParticipatingUserEntities').mockImplementation(async conversation => {
          return conversation;
        });
        const clearContent = vi.spyOn(repository as any, 'clearConversationContent').mockReturnValue(Promise.resolve());
        const hideMessage = vi.spyOn(repository['messageRepository'], 'deleteMessageById').mockResolvedValue(1);
        const envelope = createMessageAddEvent({
          overrides: {
            from: selfUser.id,
            conversation: selfConversation.id,
            qualified_conversation: selfConversation.qualifiedId,
          },
        });
        const message = GenericMessage.fromObject({
          messageId: createUuid(),
          [content]: {
            conversationId: deprecatedId,
            qualifiedConversationId: target,
            lastReadTimestamp: timestamp,
            clearedTimestamp: timestamp,
            messageId: 'message-to-hide',
          },
        });
        const event = await new CryptographyMapper().mapGenericMessage(message, envelope);
        assertNotNullOrUndefined(event);
        expect(repository['conversationState'].findConversation(target)).toBeUndefined();

        await repository['handleConversationEvent'](
          event as Parameters<ConversationRepository['handleConversationEvent']>[0],
        );

        expect(fetchConversation).toHaveBeenCalledTimes(1);
        expect(fetchConversation).toHaveBeenCalledWith(target);
        const cached = repository['conversationState'].findConversation(target);
        expect(cached?.qualifiedId).toEqual(target);
        expect(repository['conversationState'].findConversation({id: deprecatedId, domain: ''})).toBeUndefined();
        if (content === GenericMessageType.LAST_READ) {
          expect(cached?.last_read_timestamp()).toBe(timestamp);
        } else if (content === GenericMessageType.CLEARED) {
          expect(clearContent).toHaveBeenCalledWith(cached, timestamp);
        } else {
          expect(hideMessage).toHaveBeenCalledWith(cached, 'message-to-hide');
        }
      },
    );

    it('detects events send by a user not in the conversation', () => {
      const selfUser = generateUser();
      const conversationEntity = _generateConversation();
      const event = {
        conversation: conversationEntity.id,
        data: {},
        from: messageSenderId,
        id: createUuid(),
        time: '2017-09-06T09:43:36.528Z',
        type: 'conversation.message-add',
      };

      vi.spyOn(testFactory.user_repository, 'getUserById').mockResolvedValue(new User('', '', translateForTest));
      vi.spyOn(testFactory.conversation_repository, 'addMissingMember').mockResolvedValue(undefined);
      vi.spyOn(testFactory.conversation_repository, 'getConversationById').mockReturnValue(
        Promise.resolve(conversationEntity),
      );
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

      return testFactory.conversation_repository['handleConversationEvent'](event as any).then(() => {
        expect(testFactory.conversation_repository.addMissingMember).toHaveBeenCalledWith(
          conversationEntity,
          [
            {
              domain: '',
              id: event.from,
            },
          ],
          new Date(event.time).getTime() - 1,
        );
      });
    });

    it.each([
      {type: CONVERSATION_EVENT.MEMBER_UPDATE, from: messageSenderId},
      // system-initiated member-updates (e.g. adminless-group autopromotion) carry no `from`
      {type: CONVERSATION_EVENT.SYSTEM_MEMBER_UPDATE, from: undefined},
    ])('does not add the sender of a $type event as a participant even when unknown (WPB-28205)', ({type, from}) => {
      const selfUser = generateUser();
      const conversationEntity = _generateConversation();
      const event = {
        conversation: conversationEntity.id,
        data: {
          conversation_role: 'wire_admin',
          target: selfUser.id,
          qualified_target: selfUser.qualifiedId,
        },
        ...(from && {from}),
        id: createUuid(),
        time: '2017-09-06T09:43:36.528Z',
        type,
      };

      vi.spyOn(testFactory.user_repository, 'getUserById').mockResolvedValue(new User('', '', translateForTest));
      vi.spyOn(testFactory.conversation_repository, 'addMissingMember').mockResolvedValue(undefined);
      vi.spyOn(testFactory.conversation_repository, 'getConversationById').mockReturnValue(
        Promise.resolve(conversationEntity),
      );
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

      return testFactory.conversation_repository['handleConversationEvent'](event as any).then(() => {
        expect(testFactory.conversation_repository.addMissingMember).not.toHaveBeenCalled();
        expect(
          conversationEntity.participating_user_ids().some(participant => {
            return participant.id === messageSenderId;
          }),
        ).toBe(false);
      });
    });

    it('does not show an undefined conversation when archiving the only active conversation', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversation = _generateConversation();
      const selfUser = generateUser();

      conversationRepository['conversationState'].conversations.removeAll();
      conversationRepository['conversationState'].conversations.push(conversation);
      conversationRepository['conversationState'].activeConversation(conversation);
      vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);

      const publishSpy = vi.spyOn(amplify, 'publish');

      try {
        await conversationRepository['onMemberUpdate'](conversation, {
          data: {
            otr_archived: true,
            otr_archived_ref: '2026-08-27T10:00:00.000Z',
          },
          from: selfUser.id,
        });

        expect(conversation.is_archived()).toBe(true);
        expect(publishSpy).not.toHaveBeenCalledWith(WebAppEvents.CONVERSATION.SHOW, undefined, {});
      } finally {
        publishSpy.mockRestore();
      }
    });

    describe('conversation.mls-welcome', () => {
      it('should initialise mls 1:1 conversation after receiving a welcome', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const mockedGroupId = 'AAEAAKA0LuGtiU7NjqqlZIE2dQUAZWxuYS53aXJlLmxpbms=';

        const conversation = _generateConversation({
          groupId: mockedGroupId,
          type: CONVERSATION_TYPE.ONE_TO_ONE,
          protocol: CONVERSATION_PROTOCOL.MLS,
        });

        const otherUserId = {id: 'f718410c-3833-479d-bd80-a5df01138411', domain: 'test-domain'};
        const otherUser = new User(otherUserId.id, otherUserId.domain, translateForTest);
        otherUser.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);

        conversationRepository['userState'].users.push(otherUser);
        conversation.participating_user_ids([otherUserId]);
        conversation.connection(null);

        conversationRepository['conversationState'].conversations([conversation]);

        const welcomeEvent: ConversationMLSWelcomeEvent = {
          conversation: conversation.id,
          data: requireValueForTest(conversation.groupId),
          from: 'd5a39ffb-6ce3-4cc8-9048-0e15d031b4c5',
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.MLS_WELCOME_MESSAGE,
        };

        const coreConversationService = getCoreConversationServiceForTest();

        vi.spyOn(coreConversationService, 'isMLSGroupEstablishedLocally').mockResolvedValueOnce(false);
        const selfSupportedProtocolsSpy = vi
          .spyOn(requireValueForTest(testFactory.self_repository), 'getSelfSupportedProtocols')
          .mockResolvedValue([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);

        const establishedMls1to1ConversationResponse = generateAPIConversation({
          id: {id: '04ab891e-ccf1-4dba-9d74-bacec64b5b1e', domain: 'test-domain'},
          type: CONVERSATION_TYPE.ONE_TO_ONE,
          protocol: CONVERSATION_PROTOCOL.MLS,
          overwites: {
            group_id: mockedGroupId,
            epoch: 1,
            qualified_others: [otherUserId],
            members: {
              others: [{id: otherUserId.id, status: 0, qualified_id: otherUserId}],
              self: {},
            } as any,
          },
        }) as BackendMLSConversation;

        vi.spyOn(coreConversationService, 'establishMLS1to1Conversation').mockResolvedValueOnce(
          establishedMls1to1ConversationResponse,
        );

        try {
          await conversationRepository['handleConversationEvent'](welcomeEvent);

          expect(coreConversationService.establishMLS1to1Conversation).toHaveBeenCalled();
        } finally {
          selfSupportedProtocolsSpy.mockRestore();
        }
      });
    });

    describe('conversation.asset-add', () => {
      beforeEach(() => {
        const matchUsers = new RegExp(`${escapeRegex(Config.getConfig().BACKEND_REST)}/users\\?ids=([a-z0-9-,]+)`);
        (server as any).respondWith('GET', matchUsers, (xhr: any, ids: string) => {
          const users = [];
          for (const userId of ids.split(',')) {
            users.push({
              accent_id: 0,
              assets: [],
              handle: `handle_${userId}`,
              id: userId,
              locale: 'en',
              name: `name_${userId}`,
              picture: [
                {
                  content_length: 19190,
                  content_type: 'image/jpeg',
                  data: null,
                  id: 'ab7eb2f7-7c5b-4e55-ab16-dfc206891e67',
                  info: {
                    correlation_id: '7dfa4adf-454e-4372-a06a-7403baa36e5c',
                    height: 280,
                    nonce: '7dfa4adf-454e-4372-a06a-7403baa36e5c',
                    original_height: 960,
                    original_width: 620,
                    public: true,
                    tag: 'smallProfile',
                    width: 280,
                  },
                },
                {
                  content_length: 82690,
                  content_type: 'image/jpeg',
                  data: null,
                  id: '87c95372-fce7-4215-861a-a3e0fe262e48',
                  info: {
                    correlation_id: '7dfa4adf-454e-4372-a06a-7403baa36e5c',
                    height: 960,
                    nonce: '7dfa4adf-454e-4372-a06a-7403baa36e5c',
                    original_height: 960,
                    original_width: 620,
                    public: true,
                    tag: 'medium',
                    width: 620,
                  },
                },
              ],
            });
          }
          xhr.respond(HTTP_STATUS.OK, {'Content-Type': 'application/json'}, JSON.stringify(users));
        });

        const matchConversations = new RegExp(`${escapeRegex(Config.getConfig().BACKEND_REST)}/conversations/.*/(.*)`);
        (server as any).respondWith('GET', matchConversations, (xhr: any, conversationId: string) => {
          const conversation = {
            access: [CONVERSATION_ACCESS.PRIVATE],
            accessRole: CONVERSATION_LEGACY_ACCESS_ROLE.ACTIVATED,
            creator: '6761450e-1bd6-4027-a338-1191fe5e349f',
            id: conversationId,
            members: {
              others: [{id: '6761450e-1bd6-4027-a338-1191fe5e349f', status: 0}],
              self: {
                hidden: false,
                hidden_ref: null,
                id: '8a88604a-430a-42ed-966e-19a35c3d292a',
                otr_archived: false,
                otr_archived_ref: null,
                otr_muted_ref: null,
                otr_muted_status: 0,
                service: null,
                status_ref: '0.0',
                status_time: '1970-01-01T00:00:00.000Z',
              },
            },
            name: null,
            team: null,
            type: 2,
          } as unknown as ConversationDatabaseData;
          xhr.respond(HTTP_STATUS.OK, {'Content-Type': 'application/json'}, JSON.stringify(conversation));
        });
      });

      afterEach(() => {
        server.restore();
      });

      it("shows a failed message on the sender's side if the upload fails", () => {
        const selfUser = generateUser();
        const conversation_id = createUuid();
        const conversationQualifiedId = {domain: '', id: conversation_id};
        const message_id = createUuid();
        const sending_user_id = selfUser.id;
        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);
        vi.spyOn(testFactory.user_repository, 'getUserById').mockResolvedValue(selfUser);
        const currentConfiguration = Config.getConfig();
        vi.spyOn(Config, 'getConfig').mockReturnValue({
          ...currentConfiguration,
          FEATURE: {
            ...currentConfiguration.FEATURE,
            ALLOWED_FILE_UPLOAD_EXTENSIONS: ['*'],
          },
        });

        const upload_start: LegacyEventRecord = {
          category: 512,
          conversation: conversation_id,
          data: {
            content_length: 23089240,
            content_type: 'application/x-msdownload',
            info: {name: 'AirDroid_Desktop_Client_3.4.2.0.exe', nonce: '79072f78-15ee-4d54-a63c-fd46cd5607ae'},
          },
          from: sending_user_id,
          id: message_id,
          primary_key: '107',
          qualified_conversation: {domain: '', id: conversation_id},
          status: 1,
          time: '2017-09-06T09:43:32.278Z',
          type: 'conversation.asset-add',
        };
        const upload_failed: LegacyEventRecord = {
          conversation: conversation_id,
          data: {reason: 1, status: 'upload-failed'},
          from: sending_user_id,
          id: message_id,
          qualified_conversation: {domain: '', id: conversation_id},
          status: 1,
          time: '2017-09-06T16:14:08.165Z',
          type: 'conversation.asset-add',
        };

        const conversation_payload = {
          creator: conversation_et.id,
          id: conversation_id,
          qualified_id: conversationQualifiedId,
          members: {
            others: [],
            self: {
              hidden_ref: null,
              id: conversation_et.id,
              otr_archived_ref: null,
              otr_muted_ref: null,
              otr_muted_status: 0,
              service: null,
              status_ref: '0.0',
              status_time: '2015-01-28T12:53:41.847Z',
            },
          },
          name: '',
          type: 0,
        } as unknown as BackendConversation;

        vi.spyOn(testFactory.conversation_repository['conversationService'], 'getConversationById').mockResolvedValue(
          conversation_payload,
        );

        return testFactory.conversation_repository['fetchConversationById']({domain: '', id: conversation_id})
          .then(fetched_conversation => {
            expect(fetched_conversation).toBeDefined();
            testFactory.conversation_repository['conversationState'].activeConversation(fetched_conversation);
            return testFactory.conversation_repository['handleConversationEvent'](upload_start as any);
          })
          .then(() => {
            const activeConversation = testFactory.conversation_repository['conversationState'].activeConversation();
            assertNotNullOrUndefined(activeConversation);
            const number_of_messages = Object.keys(activeConversation.messages()).length;

            expect(number_of_messages).toBe(1);
            return testFactory.conversation_repository['handleConversationEvent'](upload_failed as any);
          })
          .then(() => {
            const activeConversation = testFactory.conversation_repository['conversationState'].activeConversation();
            assertNotNullOrUndefined(activeConversation);
            const number_of_messages = Object.keys(activeConversation.messages()).length;

            expect(number_of_messages).toBe(1);
          });
      });
    });

    describe('conversation.create', () => {
      let conversationId: string;
      let createEvent: ConversationCreateEvent;

      beforeEach(() => {
        vi.spyOn(testFactory.conversation_repository as any, 'onCreate');
        const mappedConversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
        vi.spyOn(testFactory.conversation_repository, 'mapConversations').mockReturnValue([mappedConversation]);
        vi.spyOn(testFactory.conversation_repository, 'updateParticipatingUserEntities').mockResolvedValue(
          mappedConversation,
        );
        vi.spyOn(testFactory.conversation_repository as any, 'saveConversation').mockResolvedValue(mappedConversation);

        conversationId = createUuid();
        createEvent = {
          conversation: conversationId,
          data: {
            access: [CONVERSATION_ACCESS.INVITE],
            access_role: CONVERSATION_LEGACY_ACCESS_ROLE.ACTIVATED,
            access_role_v2: [],
            cells_state: CONVERSATION_CELLS_STATE.DISABLED,
            creator: 'c472ba79-0bca-4a74-aaa3-a559a16705d3',
            last_event: '0.0',
            last_event_time: '1970-01-01T00:00:00.000Z',
            members: {
              others: [
                {
                  conversation_role: 'wire_admin',
                  id: 'c472ba79-0bca-4a74-aaa3-a559a16705d3',
                  qualified_id: {
                    domain: 'bella.wire.link',
                    id: 'c472ba79-0bca-4a74-aaa3-a559a16705d3',
                  },
                  status: 0,
                },
              ],
              self: {
                conversation_role: 'wire_member',
                hidden: false,
                hidden_ref: null,
                id: '9dcb21e0-9670-4d05-8590-408f3686c873',
                otr_archived: false,
                otr_archived_ref: null,
                otr_muted_ref: null,
                otr_muted_status: null,
                service: null,
                status_ref: '0.0',
                status_time: '1970-01-01T00:00:00.000Z',
              },
            },
            message_timer: null,
            name: '-, benny_bella',
            protocol: CONVERSATION_PROTOCOL.PROTEUS,
            qualified_id: {
              domain: 'bella.wire.link',
              id: 'c9405f98-e25a-4b1f-ade7-227ea765dff7',
            },
            receipt_mode: null,
            team: null,
            type: 0,
          },
          from: '',
          time: '',
          type: CONVERSATION_EVENT.CREATE,
        } as unknown as ConversationCreateEvent;
      });

      it('should process create event for a new conversation created locally', () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        conversationRepository['conversationState'].conversations([]);
        vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
          createEvent.data,
        );
        return conversationRepository['handleConversationEvent'](createEvent).then(() => {
          expect(conversationRepository['onCreate']).toHaveBeenCalled();
          expect(conversationRepository.mapConversations).toHaveBeenCalledWith([createEvent.data], 1);
        });
      });

      it('should process create event for a new conversation created remotely', () => {
        const time = new Date();
        createEvent.time = time.toISOString();

        vi.spyOn(testFactory.conversation_repository['conversationService'], 'getConversationById').mockResolvedValue(
          createEvent.data,
        );
        return testFactory.conversation_repository['handleConversationEvent'](createEvent).then(() => {
          expect(testFactory.conversation_repository['onCreate']).toHaveBeenCalled();
          expect(testFactory.conversation_repository.mapConversations).toHaveBeenCalledWith(
            [createEvent.data],
            time.getTime(),
          );
        });
      });
    });

    describe('conversation.create-meeting', () => {
      it('should process create-meeting event like conversation.create', () => {
        vi.spyOn(testFactory.conversation_repository as any, 'onCreate');
        const mappedConversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
        vi.spyOn(testFactory.conversation_repository, 'mapConversations').mockReturnValue([mappedConversation]);
        vi.spyOn(testFactory.conversation_repository, 'updateParticipatingUserEntities').mockResolvedValue(
          mappedConversation,
        );
        vi.spyOn(testFactory.conversation_repository as any, 'saveConversation').mockResolvedValue(mappedConversation);

        const createMeetingEvent = {
          conversation: createUuid(),
          data: {
            access: [CONVERSATION_ACCESS.INVITE],
            access_role: CONVERSATION_LEGACY_ACCESS_ROLE.ACTIVATED,
            access_role_v2: [],
            cells_state: CONVERSATION_CELLS_STATE.DISABLED,
            creator: 'c472ba79-0bca-4a74-aaa3-a559a16705d3',
            group_conv_type: GROUP_CONVERSATION_TYPE.MEETING,
            last_event: '0.0',
            last_event_time: '1970-01-01T00:00:00.000Z',
            members: {
              others: [],
              self: {
                conversation_role: 'wire_admin',
                hidden: false,
                hidden_ref: null,
                id: '9dcb21e0-9670-4d05-8590-408f3686c873',
                otr_archived: false,
                otr_archived_ref: null,
                otr_muted_ref: null,
                otr_muted_status: null,
                service: null,
                status_ref: '0.0',
                status_time: '1970-01-01T00:00:00.000Z',
              },
            },
            message_timer: null,
            name: 'Weekly sync',
            protocol: CONVERSATION_PROTOCOL.MLS,
            qualified_id: {
              domain: 'bella.wire.link',
              id: 'c9405f98-e25a-4b1f-ade7-227ea765dff7',
            },
            receipt_mode: null,
            team: null,
            type: 0,
          },
          from: '',
          time: '1970-01-01T00:00:00.001Z',
          type: CONVERSATION_EVENT.CREATE_MEETING,
        } as unknown as ConversationCreateMeetingEvent;

        vi.spyOn(
          testFactory.conversation_repository['conversationService'],
          'getConversationById',
        ).mockResolvedValueOnce(createMeetingEvent.data);

        return testFactory.conversation_repository['handleConversationEvent'](createMeetingEvent).then(() => {
          expect(testFactory.conversation_repository['onCreate']).toHaveBeenCalled();
          expect(testFactory.conversation_repository.mapConversations).toHaveBeenCalledWith(
            [createMeetingEvent.data],
            1,
          );
        });
      });

      it('injects a group creation message when create-meeting has participants', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const injectEventSpy = vi
          .spyOn(conversationRepository['eventRepository'], 'injectEvent')
          .mockResolvedValue(undefined);
        const updateParticipatingUserEntitiesSpy = vi
          .spyOn(conversationRepository, 'updateParticipatingUserEntities')
          .mockResolvedValue(conversation_et);
        const saveConversationSpy = vi
          .spyOn(conversationRepository as any, 'saveConversation')
          .mockResolvedValue(false);

        try {
          const otherUserId = {
            domain: 'bella.wire.link',
            id: 'c472ba79-0bca-4a74-aaa3-a559a16705d3',
          };

          const createMeetingEvent: ConversationCreateMeetingEvent = {
            conversation: createUuid(),
            data: {
              access: [CONVERSATION_ACCESS.INVITE],
              access_role: CONVERSATION_LEGACY_ACCESS_ROLE.ACTIVATED,
              access_role_v2: [],
              cells_state: CONVERSATION_CELLS_STATE.DISABLED,
              creator: '9dcb21e0-9670-4d05-8590-408f3686c873',
              epoch: 0,
              group_conv_type: GROUP_CONVERSATION_TYPE.MEETING,
              group_id: 'meeting-group-id',
              last_event: '0.0',
              last_event_time: '1970-01-01T00:00:00.000Z',
              members: {
                others: [
                  {
                    conversation_role: 'wire_member',
                    id: otherUserId.id,
                    qualified_id: otherUserId,
                    status: 0,
                  },
                ],
                self: {
                  conversation_role: 'wire_admin',
                  hidden: false,
                  hidden_ref: null,
                  id: '9dcb21e0-9670-4d05-8590-408f3686c873',
                  otr_archived: false,
                  otr_archived_ref: null,
                  otr_muted_ref: null,
                  otr_muted_status: null,
                  service: null,
                  status_ref: '0.0',
                  status_time: '1970-01-01T00:00:00.000Z',
                },
              },
              message_timer: undefined,
              name: 'Weekly sync',
              protocol: CONVERSATION_PROTOCOL.MLS,
              qualified_id: {
                domain: 'bella.wire.link',
                id: 'c9405f98-e25a-4b1f-ade7-227ea765dff7',
              },
              receipt_mode: undefined,
              team: undefined,
              type: 0,
            },
            from: '',
            time: '1970-01-01T00:00:00.001Z',
            type: CONVERSATION_EVENT.CREATE_MEETING,
          };

          vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
            createMeetingEvent.data,
          );

          await conversationRepository['handleConversationEvent'](createMeetingEvent);

          expect(injectEventSpy).toHaveBeenCalledWith(
            expect.objectContaining({type: CONVERSATION.GROUP_CREATION}),
            expect.anything(),
          );
          expect(injectEventSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({type: CONVERSATION.ONE2ONE_CREATION}),
            expect.anything(),
          );
        } finally {
          injectEventSpy.mockRestore();
          updateParticipatingUserEntitiesSpy.mockRestore();
          saveConversationSpy.mockRestore();
        }
      });
    });

    describe('conversation.delete-meeting', () => {
      const createDeleteMeetingEvent = (conversation: Conversation): ConversationDeleteMeetingEvent => {
        return {
          conversation: conversation.id,
          data: null,
          from: createUuid(),
          qualified_conversation: conversation.qualifiedId,
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.DELETE_MEETING,
        };
      };

      const createDeleteEvent = (conversation: Conversation): ConversationDeleteEvent => {
        return {
          conversation: conversation.id,
          data: null,
          from: createUuid(),
          qualified_conversation: conversation.qualifiedId,
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.DELETE,
        };
      };

      const saveMeetingConversation = async (): Promise<Conversation> => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const meetingConversation = _generateConversation({
          protocol: CONVERSATION_PROTOCOL.MLS,
          overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
        });
        await conversationRepository['saveConversation'](meetingConversation);
        return meetingConversation;
      };

      let deleteFromDbSpy: MockInstance;
      let wipeMeetingConversationSpy: MockInstance;

      beforeEach(() => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        deleteFromDbSpy = vi
          .spyOn(conversationRepository['conversationService'], 'deleteConversationFromDb')
          .mockResolvedValue('');
        wipeMeetingConversationSpy = vi
          .spyOn(conversationRepository, 'wipeMLSCapableConversation')
          .mockResolvedValue(undefined);
      });

      afterEach(() => {
        deleteFromDbSpy.mockRestore();
        wipeMeetingConversationSpy.mockRestore();
      });

      it('deletes a local meeting conversation without a delete notification', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const meetingConversation = await saveMeetingConversation();
        const publishSpy = vi.spyOn(amplify, 'publish');

        try {
          await conversationRepository['handleConversationEvent'](createDeleteMeetingEvent(meetingConversation));

          expect(
            conversationRepository['conversationState'].findConversation(meetingConversation.qualifiedId),
          ).toBeUndefined();
          expect(publishSpy).not.toHaveBeenCalledWith(WebAppEvents.NOTIFICATION.NOTIFY, expect.anything());
        } finally {
          publishSpy.mockRestore();
        }
      });

      it.each([
        {
          name: 'regular group',
          params: {type: CONVERSATION_TYPE.REGULAR},
        },
        {
          name: 'channel',
          params: {overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.CHANNEL}},
        },
        {
          name: '1:1',
          params: {type: CONVERSATION_TYPE.ONE_TO_ONE},
        },
      ])('ignores conversation.delete-meeting for a $name', async ({params}) => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const conversation = _generateConversation(params);
        await conversationRepository['saveConversation'](conversation);

        await conversationRepository['handleConversationEvent'](createDeleteMeetingEvent(conversation));

        expect(conversationRepository['conversationState'].findConversation(conversation.qualifiedId)).toBe(
          conversation,
        );
      });

      it('does not throw when the conversation is unknown', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const getConversationByIdSpy = vi
          .spyOn(conversationRepository, 'getConversationById')
          .mockRejectedValue(
            new ConversationError(
              ConversationError.TYPE.CONVERSATION_NOT_FOUND,
              ConversationError.MESSAGE.CONVERSATION_NOT_FOUND,
            ),
          );

        const unknownConversation = _generateConversation({
          overwites: {group_conv_type: GROUP_CONVERSATION_TYPE.MEETING},
        });

        try {
          await expect(
            conversationRepository['handleConversationEvent'](createDeleteMeetingEvent(unknownConversation)),
          ).resolves.toBeUndefined();
        } finally {
          getConversationByIdSpy.mockRestore();
        }
      });

      it('still deletes a conversation.delete event and notifies', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const conversation = _generateConversation();
        await conversationRepository['saveConversation'](conversation);
        const publishSpy = vi.spyOn(amplify, 'publish');

        try {
          await conversationRepository['handleConversationEvent'](createDeleteEvent(conversation));

          expect(
            conversationRepository['conversationState'].findConversation(conversation.qualifiedId),
          ).toBeUndefined();
          expect(publishSpy).toHaveBeenCalledWith(
            WebAppEvents.NOTIFICATION.NOTIFY,
            expect.objectContaining({system_message_type: SystemMessageType.CONVERSATION_DELETE}),
          );
        } finally {
          publishSpy.mockRestore();
        }
      });

      it('leaves an active call and clears calling state for a deleted meeting conversation', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const meetingConversation = await saveMeetingConversation();
        const callState = container.resolve(CallState);
        const selfUser = new User('', '', translateForTest);
        selfUser.isMe = true;
        const selfParticipant = new Participant(selfUser, 'client1');
        const call = new Call(
          {domain: 'caller.com', id: 'caller-id'},
          meetingConversation,
          CONV_TYPE.CONFERENCE_MLS,
          selfParticipant,
          CALL_TYPE.NORMAL,
          createMediaDevicesHandlerForTest(),
        );
        call.state(CALL_STATE.MEDIA_ESTAB);
        callState.calls.push(call);

        const leaveCallSpy = vi.spyOn(conversationRepository['callingRepository'], 'leaveCall');

        try {
          await conversationRepository['handleConversationEvent'](createDeleteMeetingEvent(meetingConversation));

          expect(leaveCallSpy).toHaveBeenCalledWith(
            meetingConversation.qualifiedId,
            LEAVE_CALL_REASON.USER_IS_REMOVED_FROM_CONVERSATION,
          );
          expect(conversationRepository['callingRepository'].findCall(meetingConversation.qualifiedId)).toBeUndefined();
          expect(callState.activeCalls()).toHaveLength(0);
        } finally {
          leaveCallSpy.mockRestore();
          callState.calls.removeAll();
        }
      });

      it('succeeds when there is no call for the meeting conversation', async () => {
        const conversationRepository = requireValueForTest(testFactory.conversation_repository);
        const meetingConversation = await saveMeetingConversation();
        const leaveCallSpy = vi.spyOn(conversationRepository['callingRepository'], 'leaveCall');

        try {
          await conversationRepository['handleConversationEvent'](createDeleteMeetingEvent(meetingConversation));

          expect(
            conversationRepository['conversationState'].findConversation(meetingConversation.qualifiedId),
          ).toBeUndefined();
          expect(leaveCallSpy).toHaveBeenCalledWith(
            meetingConversation.qualifiedId,
            LEAVE_CALL_REASON.USER_IS_REMOVED_FROM_CONVERSATION,
          );
          expect(conversationRepository['callingRepository'].findCall(meetingConversation.qualifiedId)).toBeUndefined();
        } finally {
          leaveCallSpy.mockRestore();
        }
      });
    });

    describe('conversation.member-join', () => {
      let memberJoinEvent: ConversationMemberJoinEvent;

      beforeEach(async () => {
        vi.spyOn(testFactory.conversation_repository as any, 'onMemberJoin');
        vi.spyOn(testFactory.conversation_repository, 'updateParticipatingUserEntities');
        vi.spyOn(testFactory.user_repository, 'getUsersById').mockReturnValue(Promise.resolve([]));
        vi.spyOn(getCoreConversationServiceForTest(), 'mlsGroupExistsLocally').mockReturnValue(Promise.resolve(true));

        conversation_et = _generateConversation();

        await testFactory.conversation_repository['saveConversation'](conversation_et);
        vi.spyOn(
          testFactory.conversation_repository['conversationRoleRepository'],
          'updateConversationRoles',
        ).mockResolvedValue(undefined);
        vi.spyOn(testFactory.user_repository, 'getUserById').mockImplementation(async userId => {
          return generateUser(userId);
        });
        vi.spyOn(requireValueForTest(testFactory.conversation_service), 'getConversationById').mockImplementation(
          async conversationId => {
            const conversation =
              testFactory.conversation_repository['conversationState'].findConversation(conversationId);

            return generateAPIConversation({id: conversationId, protocol: conversation?.protocol});
          },
        );

        memberJoinEvent = {
          conversation: conversation_et.id,
          data: {
            user_ids: ['9028624e-bfef-490a-ba61-01683f5ccc83'],
          },
          from: 'd5a39ffb-6ce3-4cc8-9048-0e15d031b4c5',
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.MEMBER_JOIN,
        };
      });

      it('should process member-join event when joining a group conversation', () => {
        const selfUser = generateUser();
        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        return testFactory.conversation_repository['handleConversationEvent'](memberJoinEvent).then(() => {
          expect(testFactory.conversation_repository['onMemberJoin']).toHaveBeenCalled();
          expect(testFactory.conversation_repository.updateParticipatingUserEntities).toHaveBeenCalled();
        });
      });

      it.each([CONVERSATION_PROTOCOL.MIXED, CONVERSATION_PROTOCOL.MLS])(
        'should add other self clients to mls/mixed conversation MLS group if user was event creator',
        async protocol => {
          const mockDomain = 'example.com';
          const mockSelfClientId = 'self-client-id';
          const selfUser = generateUser({id: createUuid(), domain: mockDomain});

          const conversationEntity = _generateConversation({
            protocol: protocol,
            id: {domain: mockDomain, id: 'test-id'},
          });

          testFactory.conversation_repository['saveConversation'](conversationEntity);

          const memberJoinEvent = {
            conversation: conversationEntity.id,
            data: {
              user_ids: [selfUser.id],
            },
            from: selfUser.id,
            time: '2015-04-27T11:42:31.475Z',
            type: CONVERSATION_EVENT.MEMBER_JOIN,
          } as ConversationMemberJoinEvent;

          vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

          Object.defineProperty(container.resolve(Core), 'clientId', {
            get: vi.fn(() => {
              return mockSelfClientId;
            }),
            configurable: true,
          });

          vi.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

          const conversationRepo = requireValueForTest(testFactory.conversation_repository);
          vi.spyOn(conversationRepo['conversationService'], 'mlsGroupExistsLocally').mockResolvedValue(false);

          return testFactory.conversation_repository['handleConversationEvent'](memberJoinEvent).then(() => {
            expect(testFactory.conversation_repository['onMemberJoin']).toHaveBeenCalled();
            expect(testFactory.conversation_repository.updateParticipatingUserEntities).toHaveBeenCalled();

            testFactory.conversation_repository['saveConversation'](conversationEntity);

            const memberJoinEvent = {
              conversation: conversationEntity.id,
              data: {
                user_ids: [selfUser.id],
              },
              from: selfUser.id,
              time: '2015-04-27T11:42:31.475Z',
              type: CONVERSATION_EVENT.MEMBER_JOIN,
            } as ConversationMemberJoinEvent;

            vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

            Object.defineProperty(container.resolve(Core), 'clientId', {value: mockSelfClientId});

            vi.spyOn(getMlsServiceForTest(), 'conversationExists').mockResolvedValueOnce(true);

            const conversationRepo = requireValueForTest(testFactory.conversation_repository);
            vi.spyOn(conversationRepo['conversationService'], 'mlsGroupExistsLocally').mockResolvedValue(false);

            return testFactory.conversation_repository['handleConversationEvent'](memberJoinEvent).then(() => {
              expect(testFactory.conversation_repository['onMemberJoin']).toHaveBeenCalled();
              expect(testFactory.conversation_repository.updateParticipatingUserEntities).toHaveBeenCalled();
            });
          });
        },
      );

      it('should ignore member-join event when accepting a 1to1 conversation', () => {
        const selfUser = generateUser();
        const conversation = _generateConversation({
          id: {id: 'one2one-id', domain: 'one2one-domain'},
          type: CONVERSATION_TYPE.ONE_TO_ONE,
        });

        const memberJoinEvent = {
          conversation: conversation.id,
          data: {
            user_ids: [selfUser.id],
          },
          from: selfUser.id,
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.MEMBER_JOIN,
        } as ConversationMemberJoinEvent;

        const conversationRepo = requireValueForTest(testFactory.conversation_repository);
        conversationRepo['conversationState'].conversations.push(conversation);

        // conversation has a corresponding pending connection
        const connectionEntity = new ConnectionEntity();
        connectionEntity.conversationId = conversation.qualifiedId;
        connectionEntity.userId = {domain: '', id: ''};
        connectionEntity.status(ConnectionStatus.PENDING);
        requireValueForTest(testFactory.connection_repository).addConnectionEntity(connectionEntity);

        vi.spyOn(conversationRepo['userState'], 'self').mockReturnValue(selfUser);

        return conversationRepo['handleConversationEvent'](memberJoinEvent).then(() => {
          expect(conversationRepo['onMemberJoin']).toHaveBeenCalled();
          expect(conversationRepo.updateParticipatingUserEntities).not.toHaveBeenCalled();
        });
      });

      it('should resolve 1:1 conversation on member-join event', () => {
        const selfUser = generateUser();
        const conversation = _generateConversation({
          id: {id: 'one2one2-id', domain: 'one2one2-domain'},
          type: CONVERSATION_TYPE.ONE_TO_ONE,
        });

        const otherUser = generateUser();

        conversation.participating_user_ids.push(otherUser.qualifiedId);

        const memberJoinEvent = {
          conversation: conversation.id,
          data: {
            user_ids: [selfUser.id],
          },
          from: selfUser.id,
          time: '2015-04-27T11:42:31.475Z',
          type: CONVERSATION_EVENT.MEMBER_JOIN,
        } as ConversationMemberJoinEvent;

        const conversationRepo = requireValueForTest(testFactory.conversation_repository);
        const userRepo = requireValueForTest(testFactory.user_repository);
        conversationRepo['conversationState'].conversations.push(conversation);

        vi.spyOn(conversationRepo, 'resolve1To1Conversation').mockResolvedValueOnce(conversation);

        vi.spyOn(conversationRepo['conversationService'], 'getConversationById').mockResolvedValue(
          generateAPIConversation({}),
        );

        vi.spyOn(userRepo, 'getUserById').mockResolvedValue(selfUser);

        const connectionEntity = new ConnectionEntity();
        connectionEntity.conversationId = conversation.qualifiedId;
        connectionEntity.userId = otherUser.qualifiedId;
        connectionEntity.status(ConnectionStatus.SENT);
        requireValueForTest(testFactory.connection_repository).addConnectionEntity(connectionEntity);

        vi.spyOn(conversationRepo['userState'], 'self').mockReturnValue(selfUser);

        return conversationRepo['handleConversationEvent'](memberJoinEvent).then(() => {
          expect(conversationRepo['onMemberJoin']).toHaveBeenCalled();
          expect(conversationRepo.updateParticipatingUserEntities).toHaveBeenCalled();
          expect(conversationRepo.resolve1To1Conversation).toHaveBeenCalled();
        });
      });
    });

    describe('conversation.message-delete', () => {
      let message_et: Message;
      const selfUser = generateUser();

      beforeEach(() => {
        conversation_et = _generateConversation();
        return testFactory.conversation_repository['saveConversation'](conversation_et).then(() => {
          message_et = new Message(createUuid(), undefined, translateForTest);
          message_et.from = selfUser.id;
          conversation_et.addMessage(message_et);

          vi.spyOn(testFactory.conversation_repository, 'addDeleteMessage').mockImplementation(() => {
            return undefined;
          });
          vi.spyOn(testFactory.conversation_repository as any, 'onMessageDeleted');
        });
      });

      afterEach(() => {
        return conversation_et.removeMessages();
      });

      it('should not delete message if user is not matching', async () => {
        const message_delete_event: DeleteEvent = createDeleteEvent(message_et.id, conversation_et.id);

        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        expect(conversation_et.getMessage(message_et.id)).toBeDefined();
        await expect(
          testFactory.conversation_repository['handleConversationEvent'](message_delete_event),
        ).rejects.toMatchObject({
          type: ConversationError.TYPE.WRONG_USER,
        });
        expect(testFactory.conversation_repository['onMessageDeleted']).toHaveBeenCalled();
        expect(conversation_et.getMessage(message_et.id)).toBeDefined();
        expect(testFactory.conversation_repository.addDeleteMessage).not.toHaveBeenCalled();
      });

      it('should delete message if user is self', () => {
        vi.spyOn(testFactory.event_service, 'deleteEvent').mockResolvedValue(1);
        const message_delete_event: DeleteEvent = {
          conversation: conversation_et.id,
          data: {
            deleted_time: 0,
            message_id: message_et.id,
            time: '',
          },
          from: selfUser.id,
          id: createUuid(),
          qualified_conversation: {domain: '', id: conversation_et.id},
          time: new Date().toISOString(),
          type: ClientEvent.CONVERSATION.MESSAGE_DELETE,
        };

        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        expect(conversation_et.getMessage(message_et.id)).toBeDefined();
        return testFactory.conversation_repository['handleConversationEvent'](message_delete_event).then(() => {
          expect(testFactory.conversation_repository['onMessageDeleted']).toHaveBeenCalled();
          expect(testFactory.event_service.deleteEvent).toHaveBeenCalledTimes(1);
          expect(testFactory.conversation_repository.addDeleteMessage).not.toHaveBeenCalled();
        });
      });

      it('should delete message and add delete message if user is not self', () => {
        vi.spyOn(testFactory.event_service, 'deleteEvent').mockResolvedValue(1);

        const message_delete_event = createDeleteEvent(message_et.id, conversation_et.id);
        message_et.from = message_delete_event.from;

        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        expect(conversation_et.getMessage(message_et.id)).toBeDefined();
        return testFactory.conversation_repository['handleConversationEvent'](message_delete_event).then(() => {
          expect(testFactory.conversation_repository['onMessageDeleted']).toHaveBeenCalled();
          expect(testFactory.event_service.deleteEvent).toHaveBeenCalledTimes(1);
          expect(testFactory.conversation_repository.addDeleteMessage).toHaveBeenCalled();
        });
      });

      it('should delete message and skip adding delete message for ephemeral messages', () => {
        vi.spyOn(testFactory.event_service, 'deleteEvent').mockResolvedValue(1);
        const other_user_id = createUuid();
        message_et.from = other_user_id;
        message_et.ephemeral_expires(true);

        const message_delete_event = createDeleteEvent(message_et.id, conversation_et.id);

        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        expect(conversation_et.getMessage(message_et.id)).toBeDefined();
        return testFactory.conversation_repository['handleConversationEvent'](message_delete_event).then(() => {
          expect(testFactory.conversation_repository['onMessageDeleted']).toHaveBeenCalled();
          expect(testFactory.event_service.deleteEvent).toHaveBeenCalledTimes(1);
          expect(testFactory.conversation_repository.addDeleteMessage).not.toHaveBeenCalled();
        });
      });
    });

    describe('conversation.message-hidden', () => {
      let messageId: string;
      const selfUser = generateUser();

      beforeEach(() => {
        conversation_et = _generateConversation();

        return testFactory.conversation_repository['saveConversation'](conversation_et).then(() => {
          const messageToHideEt = new Message(createUuid(), undefined, translateForTest);
          conversation_et.addMessage(messageToHideEt);

          messageId = messageToHideEt.id;
          vi.spyOn(testFactory.conversation_repository as any, 'onMessageHidden');
        });
      });

      it('should not hide message if sender is not self user', async () => {
        const messageHiddenEvent: MessageHiddenEvent = {
          conversation: selfConversation.id,
          data: {
            qualifiedConversationId: conversation_et.qualifiedId,
            message_id: messageId,
          },
          from: createUuid(),
          id: createUuid(),
          qualified_conversation: selfConversation.qualifiedId,
          time: new Date().toISOString(),
          type: ClientEvent.CONVERSATION.MESSAGE_HIDDEN,
        };

        expect(conversation_et.getMessage(messageId)).toBeDefined();

        await expect(
          testFactory.conversation_repository['handleConversationEvent'](messageHiddenEvent),
        ).rejects.toMatchObject({
          type: ConversationError.TYPE.WRONG_USER,
        });
        expect(testFactory.conversation_repository['onMessageHidden']).toHaveBeenCalled();
        expect(conversation_et.getMessage(messageId)).toBeDefined();
      });

      it('should hide message if sender is self user', () => {
        vi.spyOn(testFactory.event_service, 'deleteEvent').mockResolvedValue(1);
        const messageHiddenEvent: MessageHiddenEvent = {
          conversation: selfConversation.id,
          data: {
            qualifiedConversationId: conversation_et.qualifiedId,
            message_id: messageId,
          },
          from: selfUser.id,
          id: createUuid(),
          qualified_conversation: selfConversation.qualifiedId,
          time: new Date().toISOString(),
          type: ClientEvent.CONVERSATION.MESSAGE_HIDDEN,
        };

        expect(conversation_et.getMessage(messageId)).toBeDefined();

        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        return testFactory.conversation_repository['handleConversationEvent'](messageHiddenEvent).then(() => {
          expect(testFactory.conversation_repository['onMessageHidden']).toHaveBeenCalled();
          expect(testFactory.event_service.deleteEvent).toHaveBeenCalledTimes(1);
        });
      });

      it('should not hide message if not send via self conversation', async () => {
        vi.spyOn(testFactory.event_service, 'deleteEvent').mockResolvedValue(1);
        const messageHiddenEvent: MessageHiddenEvent = {
          conversation: createUuid(),
          data: {
            qualifiedConversationId: conversation_et.qualifiedId,
            message_id: messageId,
          },
          from: selfUser.id,
          id: createUuid(),
          qualified_conversation: {domain: '', id: conversation_et.id},
          time: new Date().toISOString(),
          type: ClientEvent.CONVERSATION.MESSAGE_HIDDEN,
        };

        expect(conversation_et.getMessage(messageId)).toBeDefined();
        vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);

        await expect(
          testFactory.conversation_repository['handleConversationEvent'](messageHiddenEvent),
        ).rejects.toMatchObject({
          type: ConversationError.TYPE.WRONG_CONVERSATION,
        });
        expect(testFactory.event_service.deleteEvent).not.toHaveBeenCalled();
      });

      it('syncs message deletion with the database', () => {
        const deletedMessagePayload = {
          conversation: createUuid(),
          from: '',
          id: createUuid(),
          time: '',
          type: CONVERSATION_EVENT.DELETE,
        };

        const conversationEntity = new Conversation('', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
        vi.spyOn(conversationEntity, 'removeMessageById').mockImplementation(() => {
          return undefined;
        });

        const conversationRepository = testFactory.conversation_repository;
        vi.spyOn(conversationRepository['conversationState'], 'findConversation').mockReturnValue(conversationEntity);

        conversationRepository['deleteLocalMessageEntity']({oldObj: deletedMessagePayload} as any);

        expect(conversationRepository['conversationState'].findConversation).toHaveBeenCalledWith({
          domain: '',
          id: deletedMessagePayload.conversation,
        });
        expect(conversationEntity.removeMessageById).toHaveBeenCalledWith(deletedMessagePayload.id);
      });
    });
  });

  describe('findConversation', () => {
    let conversationRepository: ConversationRepository;
    const conversationIds = ['40b05b5f-d906-4276-902c-3fa16af3b2bd', '3dd5a837-a7a5-40c6-b6c9-b1ab155e1e55'];
    beforeEach(() => {
      conversationRepository = testFactory.conversation_repository;

      const conversationEntities = conversationIds.map(id => {
        return new Conversation(id, '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      });
      conversationRepository['conversationState'].conversations(conversationEntities);
    });

    afterEach(() => {
      conversationRepository['conversationState'].conversations([]);
    });

    it('does not return any conversation if team is marked for deletion', () => {
      vi.spyOn(conversationRepository['teamState'], 'isTeamDeleted').mockReturnValue(false);
      conversationIds.forEach(conversationId => {
        expect(
          conversationRepository['conversationState'].findConversation({domain: '', id: conversationId}),
        ).toBeDefined();
      });

      (conversationRepository['teamState'].isTeamDeleted as any).mockReturnValue(true);
      conversationIds.forEach(conversationId => {
        expect(
          conversationRepository['conversationState'].findConversation({domain: '', id: conversationId}),
        ).not.toBeDefined();
      });
    });

    it('returns the conversation if present in the local conversations', () => {
      conversationIds.forEach(conversationId => {
        expect(
          conversationRepository['conversationState'].findConversation({domain: '', id: conversationId}),
        ).toBeDefined();
      });

      const inexistentConversationIds = [
        'f573c44f-c549-4e8f-a4d5-20fdc7adc789',
        'eece4e13-41d4-4ea8-9aa3-383a710a5137',
      ];
      inexistentConversationIds.forEach(conversationId => {
        expect(
          conversationRepository['conversationState'].findConversation({domain: '', id: conversationId}),
        ).not.toBeDefined();
      });
    });
  });

  describe('Encryption', () => {
    let anne: User;
    let bob: User;
    let jane: User;
    let john: User;
    let lara: User;

    beforeEach(() => {
      anne = new User('', null as unknown as string, translateForTest);
      anne.name('Anne');

      bob = new User('532af01e-1e24-4366-aacf-33b67d4ee376', null as unknown as string, translateForTest);
      bob.name('Bob');

      jane = new User(entities.user.jane_roe.id, null as unknown as string, translateForTest);
      jane.name('Jane');

      john = new User(entities.user.john_doe.id, null as unknown as string, translateForTest);
      john.name('John');

      const johns_computer = new ClientEntity(false, null);
      johns_computer.id = '83ad5d3c31d3c76b';
      johns_computer.class = ClientClassification.TABLET;
      john.devices.push(johns_computer);

      lara = new User('', null as unknown as string, translateForTest);
      lara.name('Lara');

      const bobs_computer = new ClientEntity(false, null);
      bobs_computer.id = '74606e4c02b2c7f9';
      bobs_computer.class = ClientClassification.DESKTOP;

      const bobs_phone = new ClientEntity(false, null);
      bobs_phone.id = '8f63631e129ed19d';
      bobs_phone.class = ClientClassification.PHONE;

      bob.devices.push(bobs_computer);
      bob.devices.push(bobs_phone);

      const dudes = _generateConversation();
      dudes.name('Web Dudes');
      dudes.participating_user_ets.push(bob);
      dudes.participating_user_ets.push(john);

      const gals = _generateConversation();
      gals.name('Web Gals');
      gals.participating_user_ets.push(anne);
      gals.participating_user_ets.push(jane);
      gals.participating_user_ets.push(lara);

      const mixed_group = _generateConversation();
      mixed_group.name('Web Dudes & Gals');
      mixed_group.participating_user_ets.push(anne);
      mixed_group.participating_user_ets.push(bob);
      mixed_group.participating_user_ets.push(jane);
      mixed_group.participating_user_ets.push(john);
      mixed_group.participating_user_ets.push(lara);

      return Promise.all([
        testFactory.conversation_repository['saveConversation'](dudes),
        testFactory.conversation_repository['saveConversation'](gals),
        testFactory.conversation_repository['saveConversation'](mixed_group),
      ]);
    });

    it('should know all users participating in a conversation (including the self user)', () => {
      const [, , users] = testFactory.conversation_repository['conversationState'].conversations();
      return testFactory.conversation_repository
        .getAllUsersInConversation({domain: '', id: users.id})
        .then(user_ets => {
          expect(user_ets.length).toBe(3);
          expect(testFactory.conversation_repository['conversationState'].conversations().length).toBe(5);
        });
    });
  });

  describe('typing notifications', () => {
    it.each(['sendTypingStart', 'sendTypingStop'] as const)(
      'does not reject when %s fails on the backend',
      async method => {
        const rejection = Promise.reject(new Error('Conversation not found'));
        const coreService = getCoreConversationServiceForTest() as any;
        coreService[method] = vi.fn().mockReturnValue(rejection);

        await expect(testFactory.conversation_repository[method](conversation_et)).resolves.toBeUndefined();
        await expect(rejection).rejects.toThrow();
        expect(coreService[method]).toHaveBeenCalledWith(conversation_et.qualifiedId);
      },
    );
  });

  describe('addMissingMember', () => {
    it('injects a member-join event if unknown user is detected', () => {
      const conversationId = createUuid();
      const conversationEntity = _generateConversation({id: {domain: '', id: conversationId}});
      const sender = {domain: '', id: 'unknown-user-id'};
      const event = EventBuilder.buildMemberJoin(conversationEntity, sender, [sender], 1);
      vi.spyOn(EventBuilder, 'buildMemberJoin').mockReturnValue(event);

      return testFactory.conversation_repository.addMissingMember(conversationEntity, [sender], 0).then(() => {
        expect(testFactory.event_repository.injectEvent).toHaveBeenCalledWith(event, EventRepository.SOURCE.INJECTED);
      });
    });
  });

  describe('given a composite message event in a conversation', () => {
    it('when the event is ButtonActionConfirmationEvent from another user, then marks the button as selected', async () => {
      // given
      const selfUser = generateUser();
      const botUserId = generateUser();
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);
      vi.spyOn(testFactory.conversation_repository['eventService'], 'updateEventSequentially').mockReturnValue(
        Promise.resolve(0),
      );

      const conversationEntity = _generateConversation({type: CONVERSATION_TYPE.GLOBAL_TEAM});

      // Make sure the conversation is in the conversation state
      testFactory.conversation_repository['conversationState'].conversations.push(conversationEntity);

      // Set the self user on the conversation entity (for consistency)
      conversationEntity.selfUser(selfUser);

      const buttonActionConfirmationEvent: ButtonActionConfirmationEvent = {
        conversation: conversationEntity.id,
        data: {
          buttonId: 'button-id',
          messageId: 'message-id',
        },
        from: botUserId.id,
        id: createUuid(),
        qualified_conversation: conversationEntity.qualifiedId,
        time: new Date().toISOString(),
        type: ClientEvent.CONVERSATION.BUTTON_ACTION_CONFIRMATION,
      };

      const message = new CompositeMessage(buttonActionConfirmationEvent.data.messageId, translateForTest);
      conversationEntity.addMessage(message);

      expect(message.selectedButtonId()).toBeFalsy();

      // when
      await testFactory.conversation_repository['handleConversationEvent'](buttonActionConfirmationEvent);

      // then - button is selected
      const retrievedMessage = conversationEntity.getMessage(
        buttonActionConfirmationEvent.data.messageId,
      ) as CompositeMessage;
      expect(retrievedMessage.selectedButtonId()).toBe(buttonActionConfirmationEvent.data.buttonId);
    });

    it('when the event is ButtonActionEvent from the self user, then marks the button as selected', async () => {
      // given
      const selfUser = generateUser();
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);
      vi.spyOn(testFactory.conversation_repository['eventService'], 'updateEventSequentially').mockReturnValue(
        Promise.resolve(0),
      );

      const conversationEntity = _generateConversation({type: CONVERSATION_TYPE.GLOBAL_TEAM});

      // Make sure the conversation is in the conversation state
      testFactory.conversation_repository['conversationState'].conversations.push(conversationEntity);

      // Set the self user on the conversation entity
      conversationEntity.selfUser(selfUser);

      const buttonActionEvent: ButtonActionEvent = {
        conversation: conversationEntity.id,
        data: {
          buttonId: 'button-id',
          messageId: 'message-id',
        },
        from: selfUser.id,
        id: createUuid(),
        qualified_conversation: conversationEntity.qualifiedId,
        time: new Date().toISOString(),
        type: ClientEvent.CONVERSATION.BUTTON_ACTION,
      };

      const message = new CompositeMessage(buttonActionEvent.data.messageId, translateForTest);
      conversationEntity.addMessage(message);

      expect(message.selectedButtonId()).toBeFalsy();

      // when
      await testFactory.conversation_repository['handleConversationEvent'](buttonActionEvent);

      // then - button is selected
      const retrievedMessage = conversationEntity.getMessage(buttonActionEvent.data.messageId) as CompositeMessage;
      expect(retrievedMessage.selectedButtonId()).toBe(buttonActionEvent.data.buttonId);
    });

    it('when the event is ButtonActionEvent from another user, then ignores the event and no button is selected', async () => {
      // given
      const selfUser = generateUser();
      const otherUser = generateUser();
      vi.spyOn(testFactory.conversation_repository['userState'], 'self').mockReturnValue(selfUser);
      const conversationEntity = _generateConversation({type: CONVERSATION_TYPE.GLOBAL_TEAM});

      const buttonActionEvent: ButtonActionEvent = {
        conversation: conversationEntity.id,
        data: {
          buttonId: 'button-id',
          messageId: 'message-id',
        },
        from: otherUser.id, // Event from another user should be ignored
        id: createUuid(),
        qualified_conversation: conversationEntity.qualifiedId,
        time: new Date().toISOString(),
        type: ClientEvent.CONVERSATION.BUTTON_ACTION,
      };

      const message = new CompositeMessage(buttonActionEvent.data.messageId, translateForTest);
      conversationEntity.addMessage(message);

      expect(message.selectedButtonId()).toBeFalsy();

      // when
      const requestUrl = `/conversations/${conversationEntity.qualifiedId.domain}/${conversationEntity.id}`;
      testFactory.getApiClientForTest().transport.http.client.defaults.adapter = async config => {
        if (config.url !== requestUrl) {
          throw new Error(`Unexpected API request: ${config.url ?? ''}`);
        }

        return {
          config,
          data: generateAPIConversation({id: conversationEntity.qualifiedId}),
          headers: {},
          status: 200,
          statusText: 'OK',
        };
      };
      await testFactory.conversation_repository['handleConversationEvent'](buttonActionEvent);

      // then - should remain unchanged since the event was from another user
      const retrievedMessage = conversationEntity.getMessage(buttonActionEvent.data.messageId) as CompositeMessage;
      expect(retrievedMessage.selectedButtonId()).toBeFalsy();
    });
  });

  describe('shouldSendReadReceipt', () => {
    it.each([
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.REGULAR, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.REGULAR, false],
      [CONVERSATION_PROTOCOL.MIXED, CONVERSATION_TYPE.ONE_TO_ONE, true],
      [CONVERSATION_PROTOCOL.MLS, CONVERSATION_TYPE.ONE_TO_ONE, true],
    ])('expects read receipts for %s and type %s with enabled settings: %s', (protocol, type, expected) => {
      const propertyRepository = requireValueForTest(testFactory.propertyRepository);
      propertyRepository.receiptMode(RECEIPT_MODE.ON);
      const conversation = _generateConversation({type, protocol});
      conversation.teamId = 'team';
      conversation.receiptMode(RECEIPT_MODE.ON);

      expect(testFactory.conversation_repository.expectReadReceipt(conversation)).toBe(expected);
    });

    it('uses the account preference for 1:1 conversations', () => {
      // Set a receipt mode on account-level
      const preferenceMode = RECEIPT_MODE.ON;
      const propertyRepository = testFactory.propertyRepository;
      assertNotNullOrUndefined(propertyRepository);
      propertyRepository.receiptMode(preferenceMode);

      // Set the opposite receipt mode on conversation-level
      const conversationEntity = _generateConversation({type: CONVERSATION_TYPE.ONE_TO_ONE});
      conversationEntity.receiptMode(RECEIPT_MODE.OFF);

      // Verify that the account-level preference wins
      const shouldSend = testFactory.conversation_repository.expectReadReceipt(conversationEntity);

      expect(shouldSend).toBe(!!preferenceMode);
    });

    it('uses the conversation setting for group conversations', () => {
      // Set a receipt mode on account-level
      const preferenceMode = RECEIPT_MODE.ON;
      const propertyRepository = testFactory.propertyRepository;
      assertNotNullOrUndefined(propertyRepository);
      propertyRepository.receiptMode(preferenceMode);

      // Set the opposite receipt mode on conversation-level
      const conversationEntity = _generateConversation();
      conversationEntity.receiptMode(RECEIPT_MODE.OFF);

      // Verify that the conversation-level preference wins
      const shouldSend = testFactory.conversation_repository.expectReadReceipt(conversationEntity);

      expect(shouldSend).toBe(!!conversationEntity.receiptMode());
    });
  });

  describe('checkForDeletedConversations', () => {
    it('marks inaccessible conversations as past member', async () => {
      const inaccessibleGroup = _generateConversation();
      const activeGroup = _generateConversation();
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);

      vi.spyOn(requireValueForTest(testFactory.conversation_service), 'getConversationByIds').mockResolvedValue({
        not_found: [inaccessibleGroup],
      });
      await conversationRepository['saveConversation'](inaccessibleGroup);
      await conversationRepository['saveConversation'](activeGroup);

      const currentNbConversations = conversationRepository['conversationState'].conversations().length;
      await requireValueForTest(testFactory.conversation_repository).syncDeletedConversations();

      expect(conversationRepository['conversationState'].conversations()).toHaveLength(currentNbConversations);
      expect(inaccessibleGroup.status()).toBe(ConversationStatus.PAST_MEMBER);
      expect(activeGroup.status()).toBe(ConversationStatus.CURRENT_MEMBER);
    });
  });

  function generateConversation(
    id: QualifiedId,
    name: string,
    otherMembers: QualifiedId[] = [],
    protocol = CONVERSATION_PROTOCOL.PROTEUS,
    type = CONVERSATION_TYPE.REGULAR,
  ): GeneratedConversation {
    return {
      members: {
        others:
          otherMembers.map(uid => {
            return {qualified_id: uid};
          }) || ([] as any),
        self: {},
      },
      name,
      protocol,
      qualified_id: id,
      receipt_mode: 1,
      team: 'b0dcee1f-c64e-4d40-8b50-5baf932906b8',
      type,
    };
  }

  describe('loadConversations', () => {
    beforeEach(() => {
      requireValueForTest(testFactory.conversation_repository)['conversationState'].conversations.removeAll();
    });

    it('loads all conversations from backend when there is no local conversations', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const remoteConversations = {
        found: [
          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b',
            },
            'conv1',
          ),

          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-1234-b6cb-602dac89fa1b',
            },
            'conv2',
          ),
        ],
      };
      const localConversations: any = [];

      vi.spyOn(conversationService, 'getAllConversations').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );
      vi.spyOn(conversationService, 'loadConversationStatesFromDb').mockResolvedValue(
        localConversations as unknown as ConversationDatabaseData[],
      );
      vi.spyOn(conversationService, 'saveConversationsInDb').mockImplementation(data => {
        return Promise.resolve(data);
      });

      const conversations = await conversationRepository.loadConversations([], []);

      expect(conversations).toHaveLength(remoteConversations.found.length);
    });

    it.each([true, false])('loads persisted manual markers only when enabled: %s', async isEnabled => {
      const existingConversation = _generateConversation();
      existingConversation.last_read_timestamp(500);
      existingConversation.manualUnreadTimestamp(100);
      let persistedConversations: ConversationRecord[] = [existingConversation.serialize()];
      const remoteConversations = {failed: [], found: []} as unknown as RemoteConversations;
      const [conversationRepository, {conversationService}] = buildConversationRepository(translateForTest, isEnabled);
      vi.spyOn(conversationService, 'loadConversationStatesFromDb').mockImplementation(async () => {
        return persistedConversations as unknown as ConversationDatabaseData[];
      });
      const saveConversations = vi
        .spyOn(conversationService, 'saveConversationsInDb')
        .mockImplementation(async conversations => {
          persistedConversations = conversations;

          return conversations;
        });

      const conversations = await conversationRepository['loadRemoteConversations'](remoteConversations, []);
      const conversation = requireValueForTest(conversations.at(0));
      const expectedMarker = isEnabled ? 100 : undefined;

      expect(conversation.manualUnreadTimestamp()).toBe(expectedMarker);
      expect(conversation.last_read_timestamp()).toBe(500);
      expect(conversation.effectiveReadTimestamp()).toBe(isEnabled ? 99 : 500);
      expect(conversation.isAutoReadSuppressed()).toBe(false);
      expect(conversation.hasUnread()).toBe(isEnabled);
      expect(persistedConversations.at(0)?.manual_unread_timestamp).toBe(expectedMarker);
      expect(saveConversations).toHaveBeenCalledTimes(isEnabled ? 0 : 1);

      const [reloadedRepository, reloadedDependencies] = buildConversationRepository(translateForTest, true);
      vi.spyOn(reloadedDependencies.conversationService, 'loadConversationStatesFromDb').mockResolvedValue(
        persistedConversations as unknown as ConversationDatabaseData[],
      );
      const reloadedConversations = await reloadedRepository['loadRemoteConversations'](remoteConversations, []);

      expect(reloadedConversations.at(0)?.manualUnreadTimestamp()).toBe(expectedMarker);
      expect(reloadedConversations.at(0)?.last_read_timestamp()).toBe(500);
    });

    it('loads unread history from the manual boundary without changing canonical read state', async () => {
      const [conversationRepository] = buildConversationRepository(translateForTest, true);
      const conversation = _generateConversation();
      const firstUnreadMessage = new ContentMessage(createUuid(), translateForTest);
      firstUnreadMessage.timestamp(300);
      conversation.last_read_timestamp(200);
      conversation.manualUnreadTimestamp(100);
      conversation.messages_unordered.push(firstUnreadMessage);
      const loadPrecedingEvents = vi
        .spyOn(conversationRepository['eventService'], 'loadPrecedingEvents')
        .mockResolvedValue([]);

      await conversationRepository['getUnreadEvents'](conversation);

      expect(loadPrecedingEvents).toHaveBeenCalledWith(conversation.id, new Date(100), new Date(300));
      expect(conversation.last_read_timestamp()).toBe(200);
      expect(conversation.manualUnreadTimestamp()).toBe(100);
    });

    it('loads unread history immediately after the synchronized read timestamp', async () => {
      const [conversationRepository] = buildConversationRepository(translateForTest);
      const conversation = _generateConversation();
      const firstUnreadMessage = new ContentMessage(createUuid(), translateForTest);
      firstUnreadMessage.timestamp(300);
      conversation.last_read_timestamp(200);
      conversation.messages_unordered.push(firstUnreadMessage);
      const loadPrecedingEvents = vi
        .spyOn(conversationRepository['eventService'], 'loadPrecedingEvents')
        .mockResolvedValue([]);

      await conversationRepository['getUnreadEvents'](conversation);

      expect(loadPrecedingEvents).toHaveBeenCalledWith(conversation.id, new Date(201), new Date(300));
      expect(conversation.last_read_timestamp()).toBe(200);
    });

    it('keeps a migrated unnamed team group when a canonical MLS 1:1 is also returned by the backend', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const otherUserId = {id: 'other-user', domain: 'test-domain'};
      const legacy = generateAPIConversation({
        id: {id: 'legacy-team-group', domain: 'test-domain'},
        type: CONVERSATION_TYPE.REGULAR,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          name: '',
          team: 'team-id',
          group_id: 'legacy-group-id',
          others: [otherUserId.id],
          qualified_others: [otherUserId],
        },
      }) as BackendMLSConversation;
      const canonical = generateAPIConversation({
        id: {id: 'canonical-one-to-one', domain: 'test-domain'},
        type: CONVERSATION_TYPE.ONE_TO_ONE,
        protocol: CONVERSATION_PROTOCOL.MLS,
        overwites: {
          group_id: 'canonical-group-id',
          others: [otherUserId.id],
          qualified_others: [otherUserId],
        },
      }) as BackendMLSConversation;
      for (const conversation of [legacy, canonical]) {
        conversation.members.others = [
          {id: otherUserId.id, qualified_id: otherUserId, conversation_role: 'wire_member', status: 0},
        ];
      }
      const blacklist = vi
        .spyOn(conversationRepository['conversationService'], 'blacklistConversation')
        .mockResolvedValue(undefined);

      const result = await conversationRepository['filterAbandonedProteus1to1Conversations'](
        {found: [legacy, canonical], failed: [], not_found: []},
        [],
      );

      expect(
        result.found?.map(conversation => {
          return conversation.qualified_id;
        }),
      ).toEqual([legacy.qualified_id, canonical.qualified_id]);
      expect(blacklist).not.toHaveBeenCalled();
    });

    it("does not load proteus 1:1 conversation if there's mls 1:1 conversation with the same user", async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const userId = {id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b', domain: 'staging.zinfra.io'};

      const remoteConversations = {
        found: [
          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b',
            },
            'conv1',
            [userId],
            CONVERSATION_PROTOCOL.PROTEUS,
            CONVERSATION_TYPE.ONE_TO_ONE,
          ),

          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-1234-b6cb-602dac89fa1b',
            },
            'conv2',
            [userId],
            CONVERSATION_PROTOCOL.MLS,
            CONVERSATION_TYPE.ONE_TO_ONE,
          ),
        ],
      };
      const localConversations: any = [];

      vi.spyOn(conversationService, 'getAllConversations').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );
      vi.spyOn(conversationService, 'loadConversationStatesFromDb').mockResolvedValue(
        localConversations as unknown as ConversationDatabaseData[],
      );
      vi.spyOn(conversationService, 'saveConversationsInDb').mockImplementation(data => {
        return Promise.resolve(data);
      });

      const conversations = await conversationRepository.loadConversations([], []);

      expect(conversations).toHaveLength(1);
    });

    it("still loads proteus 1:1 conversation if there's mls 1:1 conversation with the same user but conversation exists locally", async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const userId = {id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b', domain: 'staging.zinfra.io'};

      const mls1to1 = generateConversation(
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-1234-b6cb-602dac89fa1b',
        },
        'conv2',
        [userId],
        CONVERSATION_PROTOCOL.MLS,
        CONVERSATION_TYPE.ONE_TO_ONE,
      );

      const proteus1to1 = generateConversation(
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b',
        },
        'conv1',
        [userId],
        CONVERSATION_PROTOCOL.PROTEUS,
        CONVERSATION_TYPE.ONE_TO_ONE,
      );

      const remoteConversations = {
        found: [proteus1to1, mls1to1],
      };
      const localConversations: any = [proteus1to1];

      vi.spyOn(conversationService, 'getAllConversations').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );
      vi.spyOn(conversationService, 'loadConversationStatesFromDb').mockResolvedValue(
        localConversations as unknown as ConversationDatabaseData[],
      );
      vi.spyOn(conversationService, 'saveConversationsInDb').mockImplementation(data => {
        return Promise.resolve(data);
      });

      const conversations = await conversationRepository.loadConversations([], []);

      expect(conversations).toHaveLength(remoteConversations.found.length);
    });

    it('does not load connection request (type 3) conversations if their users were deleted on backend', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const userId = {id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b', domain: 'staging.zinfra.io'};

      const connectionReq = generateConversation(
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-1234-b6cb-602dac89fa1b',
        },
        'conv2',
        [userId],
        CONVERSATION_PROTOCOL.PROTEUS,
        CONVERSATION_TYPE.CONNECT,
      );

      const remoteConversations = {
        found: [connectionReq],
      };
      const localConversations: any = [connectionReq];

      vi.spyOn(conversationService, 'deleteConversationFromDb');
      vi.spyOn(conversationService, 'blacklistConversation');
      vi.spyOn(conversationService, 'getAllConversations').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );
      vi.spyOn(conversationService, 'loadConversationStatesFromDb').mockResolvedValue(
        localConversations as unknown as ConversationDatabaseData[],
      );
      vi.spyOn(conversationService, 'saveConversationsInDb').mockImplementation(data => {
        return Promise.resolve(data);
      });

      const conversations = await conversationRepository.loadConversations([], []);

      expect(conversations).toHaveLength(0);
      expect(conversationService.deleteConversationFromDb).toHaveBeenCalledWith(connectionReq.qualified_id.id);
      expect(conversationService.blacklistConversation).toHaveBeenCalledWith(connectionReq.qualified_id);
    });

    it('keeps track of missing conversations', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const conversationState = conversationRepository['conversationState'];
      const remoteConversations = {
        found: [
          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b',
            },
            'conv1',
          ),
        ],
        failed: [
          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-1234-b6cb-602dac89fa1b',
            },
            'conv2',
          ),

          generateConversation(
            {
              domain: 'staging.zinfra.io',
              id: '05d0f240-bfe9-5678-b6cb-602dac89fa1b',
            },
            'conv3',
          ),
        ],
      };

      vi.spyOn(conversationService, 'getAllConversations').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );

      await conversationRepository.loadConversations([], []);

      expect(conversationState.missingConversations).toHaveLength(remoteConversations.failed.length);
    });
  });
  describe('loadMissingConversations', () => {
    beforeEach(() => {
      requireValueForTest(testFactory.conversation_repository)['conversationState'].conversations.removeAll();
    });

    it('make sure missing conversations are properly updated', async () => {
      const conversationRepository = requireValueForTest(testFactory.conversation_repository);
      const conversationService = conversationRepository['conversationService'];
      const conversationState = conversationRepository['conversationState'];

      const missingConversations = [
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-40d7-b6cb-602dac89fa1b',
        },
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-40d7-1234-602dac89fa1b',
        },
        {
          domain: 'staging.zinfra.io',
          id: '05d0f240-bfe9-40d7-5678-602dac89fa1b',
        },
      ];

      const remoteConversations = {
        found: [generateConversation(missingConversations[0], 'conv1')],
        failed: [
          generateConversation(missingConversations[1], 'conv2').qualified_id,
          generateConversation(missingConversations[2], 'conv3').qualified_id,
        ],
      };

      conversationState.missingConversations = missingConversations;
      vi.spyOn(conversationService, 'getConversationByIds').mockResolvedValue(
        remoteConversations as unknown as RemoteConversations,
      );

      expect(conversationState.missingConversations).toHaveLength(missingConversations.length);

      await conversationRepository.loadMissingConversations();

      expect(conversationState.missingConversations).toHaveLength(remoteConversations.failed.length);
    });
  });

  describe('refreshUnavailableParticipants', () => {
    it('should refresh unavailable users', async () => {
      const conversation = _generateConversation();
      const unavailableUsers = [generateUser(), generateUser(), generateUser()].map(user => {
        user.id = '';
        user.name('');
        return user;
      });

      conversation.participating_user_ets.push(unavailableUsers[0], unavailableUsers[1], unavailableUsers[2]);

      const conversationRepo = await exposeConversationRepositoryForTest(testFactory);
      vi.spyOn(requireValueForTest(testFactory.user_repository), 'refreshUsers').mockImplementation(() => {
        unavailableUsers.forEach(user => {
          user.id = createUuid();
          user.name(faker.person.fullName());
        });

        return Promise.resolve(
          unavailableUsers.map(user => {
            return Promise.resolve(user);
          }),
        );
      });

      await conversationRepo.refreshUnavailableParticipants(conversation);

      expect(requireValueForTest(testFactory.user_repository).refreshUsers).toHaveBeenCalled();
      expect(unavailableUsers[0].name).toBeTruthy();
      expect(unavailableUsers[1].name).toBeTruthy();
      expect(unavailableUsers[2].name).toBeTruthy();
    });

    it('finishes after fetching updates and reports an individual failure separately', async () => {
      const conversation = _generateConversation();
      const unavailableUser = generateUser();
      unavailableUser.id = '';
      unavailableUser.name('');
      conversation.participating_user_ets.push(unavailableUser);

      const [conversationRepo, {userRepository, fireAndForgetInvoker}] = buildConversationRepository(translateForTest);
      const fetchUpdates = Promise.withResolvers<Promise<User>[]>();
      const userUpdate = Promise.withResolvers<User>();
      userRepository.refreshUsers = vi.fn().mockReturnValue(fetchUpdates.promise);

      const refresh = conversationRepo.refreshUnavailableParticipants(conversation);

      expect(userRepository.refreshUsers).toHaveBeenCalledWith([unavailableUser.qualifiedId]);
      fetchUpdates.resolve([userUpdate.promise]);
      await refresh;

      const refreshError = new Error('User refresh failed');
      userUpdate.reject(refreshError);
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [refreshError]);
    });
  });

  describe('refreshAllConversationsUnavailableParticipants', () => {
    it('should refresh all unavailable users & conversations', async () => {
      const conversation1 = _generateConversation();
      const conversation2 = _generateConversation();
      const unavailableUsers1 = [generateUser(), generateUser(), generateUser()].map(user => {
        user.id = '';
        user.name('');
        return user;
      });
      const unavailableUsers2 = [generateUser(), generateUser(), generateUser()].map(user => {
        user.id = '';
        user.name('');
        return user;
      });

      conversation1.participating_user_ets.push(unavailableUsers1[0], unavailableUsers1[1], unavailableUsers1[2]);
      conversation2.participating_user_ets.push(unavailableUsers2[0], unavailableUsers2[1], unavailableUsers2[2]);

      const conversationRepo = await exposeConversationRepositoryForTest(testFactory);
      requireValueForTest(testFactory.conversation_repository)['conversationState'].conversations([
        conversation1,
        conversation2,
      ]);

      vi.spyOn(requireValueForTest(testFactory.user_repository), 'refreshUsers').mockImplementation(() => {
        unavailableUsers1.forEach(user => {
          user.id = createUuid();
          user.name(faker.person.fullName());
        });
        unavailableUsers2.forEach(user => {
          user.id = createUuid();
          user.name(faker.person.fullName());
        });

        return Promise.resolve(
          unavailableUsers1.concat(unavailableUsers2).map(user => {
            return Promise.resolve(user);
          }),
        );
      });

      await conversationRepo['refreshAllConversationsUnavailableParticipants']();

      expect(requireValueForTest(testFactory.user_repository).refreshUsers).toHaveBeenCalled();
      expect(unavailableUsers1[0].name).toBeTruthy();
      expect(unavailableUsers1[1].name).toBeTruthy();
      expect(unavailableUsers1[2].name).toBeTruthy();
      expect(unavailableUsers2[0].name).toBeTruthy();
      expect(unavailableUsers2[1].name).toBeTruthy();
      expect(unavailableUsers2[2].name).toBeTruthy();
    });

    it('reports each failed user update without waiting for updates to finish', async () => {
      const conversation = _generateConversation();
      const unavailableUser = generateUser();
      unavailableUser.id = '';
      unavailableUser.name('');
      conversation.participating_user_ets.push(unavailableUser);

      const [conversationRepo, {conversationState, userRepository, fireAndForgetInvoker}] =
        buildConversationRepository(translateForTest);
      conversationState.conversations([conversation]);
      const firstUpdate = Promise.withResolvers<User>();
      const secondUpdate = Promise.withResolvers<User>();
      userRepository.refreshUsers = vi.fn().mockResolvedValue([firstUpdate.promise, secondUpdate.promise]);

      await conversationRepo['refreshAllConversationsUnavailableParticipants']();

      const firstError = new Error('First user refresh failed');
      const secondError = new Error('Second user refresh failed');
      firstUpdate.reject(firstError);
      secondUpdate.reject(secondError);
      await expectFireAndForgetInvokerErrorsForTest(fireAndForgetInvoker, [firstError, secondError]);
    });
  });

  describe('scheduleMissingUsersAndConversationsMetadataRefresh', () => {
    beforeAll(() => {
      vi.useFakeTimers();
    });

    afterAll(() => {
      vi.useRealTimers();
    });

    it('should not call loadMissingConversations & refreshAllConversationsUnavailableParticipants for non federated envs', async () => {
      const conversationRepo = await exposeConversationRepositoryForTest(testFactory);

      vi.spyOn(conversationRepo, 'loadMissingConversations');
      vi.spyOn(
        conversationRepo as unknown as {
          refreshAllConversationsUnavailableParticipants: () => Promise<void>;
        },
        'refreshAllConversationsUnavailableParticipants',
      );

      expect(conversationRepo.loadMissingConversations).not.toHaveBeenCalled();
      expect(conversationRepo['refreshAllConversationsUnavailableParticipants']).not.toHaveBeenCalled();
    });

    it('should call loadMissingConversations & refreshAllConversationsUnavailableParticipants every 3 hours for federated envs', async () => {
      Object.defineProperty(container.resolve(Core).backendFeatures, 'isFederated', {
        get: vi.fn(() => {
          return true;
        }),
        configurable: true,
      });
      const conversationRepo = await exposeConversationRepositoryForTest(testFactory);

      vi.spyOn(conversationRepo, 'loadMissingConversations');
      vi.spyOn(
        conversationRepo as unknown as {
          refreshAllConversationsUnavailableParticipants: () => Promise<void>;
        },
        'refreshAllConversationsUnavailableParticipants',
      );

      vi.advanceTimersByTime(3600000 * 4);

      await Promise.resolve();

      expect(conversationRepo.loadMissingConversations).toHaveBeenCalled();
      expect(conversationRepo['refreshAllConversationsUnavailableParticipants']).toHaveBeenCalled();
    });
  });

  describe('updateConversationProtocol', () => {
    it.each([CONVERSATION_PROTOCOL.MIXED, CONVERSATION_PROTOCOL.MLS])(
      'refreshes protocol %s without adding a migration notice',
      async protocol => {
        const conversation = _generateConversation({type: CONVERSATION_TYPE.REGULAR});
        conversation.receiptMode(RECEIPT_MODE.ON);
        const repository = await exposeConversationRepositoryForTest(testFactory);
        vi.spyOn(repository['conversationService'], 'saveConversationStateInDb').mockResolvedValue(conversation);
        vi.spyOn(repository['conversationService'], 'getConversationById').mockResolvedValue(
          generateAPIConversation({protocol, overwites: {receipt_mode: RECEIPT_MODE.ON}}),
        );
        const eventHandler = repository as unknown as {
          addEventToConversation: ConversationRepository['addEventToConversation'];
        };
        const addEvent = vi.spyOn(eventHandler, 'addEventToConversation').mockResolvedValue({
          conversationEntity: conversation,
          messageEntity: new Message('protocol-update', undefined, translateForTest),
        });
        const event = {
          data: {protocol},
          qualified_conversation: conversation.qualifiedId,
          time: '2020-10-13T14:00:00.000Z',
          type: CONVERSATION_EVENT.PROTOCOL_UPDATE,
        } as ConversationProtocolUpdateEvent;

        await repository['onProtocolUpdate'](conversation, event);

        expect(conversation.receiptMode()).toBe(
          protocol === CONVERSATION_PROTOCOL.MLS ? RECEIPT_MODE.OFF : RECEIPT_MODE.ON,
        );
        expect(conversation.protocol).toBe(protocol);
        expect(addEvent).not.toHaveBeenCalled();
      },
    );

    it.each([
      [CONVERSATION_PROTOCOL.MIXED, RECEIPT_MODE.ON],
      [CONVERSATION_PROTOCOL.MLS, RECEIPT_MODE.OFF],
    ])('persists group receipt mode when refreshing protocol %s: %s', async (protocol, expectedMode) => {
      const conversation = _generateConversation({type: CONVERSATION_TYPE.REGULAR});
      conversation.receiptMode(RECEIPT_MODE.ON);
      const repository = await exposeConversationRepositoryForTest(testFactory);
      const save = vi
        .spyOn(repository['conversationService'], 'saveConversationStateInDb')
        .mockResolvedValue(conversation);
      vi.spyOn(repository['conversationService'], 'getConversationById').mockResolvedValue(
        generateAPIConversation({protocol, overwites: {receipt_mode: RECEIPT_MODE.ON}}),
      );

      const updated = await repository['refreshConversationProtocolProperties'](conversation);

      expect(updated.receiptMode()).toBe(expectedMode);
      expect(save).toHaveBeenCalledWith(updated);
      expect(updated.serialize().receipt_mode).toBe(expectedMode);
    });

    afterEach(() => {
      vi.clearAllMocks();
    });

    it('should update the protocol-related fields after protocol was updated to mixed and inject event', async () => {
      const conversation = _generateConversation({type: CONVERSATION_TYPE.REGULAR});
      conversation.receiptMode(RECEIPT_MODE.ON);
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

      const mockedProtocolUpdateEventResponse = {
        data: {
          protocol: CONVERSATION_PROTOCOL.MIXED,
        },
        qualified_conversation: {
          domain: 'anta.wire.link',
          id: 'fb1c0e0f-60a9-4a6c-9644-041260e7aac9',
        },
        time: '2020-10-13T14:00:00.000Z',
        type: CONVERSATION_EVENT.PROTOCOL_UPDATE,
      } as ConversationProtocolUpdateEvent;

      vi.spyOn(conversationRepository['conversationService'], 'saveConversationStateInDb').mockResolvedValue({} as any);
      vi.spyOn(conversationRepository['conversationService'], 'updateConversationProtocol').mockResolvedValueOnce(
        mockedProtocolUpdateEventResponse,
      );

      const newProtocol = CONVERSATION_PROTOCOL.MIXED;
      const newCipherSuite = 1;
      const newEpoch = 2;
      const mockedConversationResponse = generateAPIConversation({
        protocol: newProtocol,
        overwites: {cipher_suite: newCipherSuite, epoch: newEpoch},
      });

      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        mockedConversationResponse,
      );

      const injectEventSpy = vi
        .spyOn(conversationRepository['eventRepository'], 'injectEvent')
        .mockResolvedValueOnce(undefined);

      const updatedConversation = await conversationRepository.updateConversationProtocol(
        conversation,
        CONVERSATION_PROTOCOL.MIXED,
      );

      expect(injectEventSpy).toHaveBeenCalledWith(
        mockedProtocolUpdateEventResponse,
        EventRepository.SOURCE.BACKEND_RESPONSE,
      );

      expect(updatedConversation.receiptMode()).toBe(RECEIPT_MODE.ON);
      expect(updatedConversation.protocol).toEqual(CONVERSATION_PROTOCOL.MIXED);
      expect(updatedConversation.cipherSuite).toEqual(newCipherSuite);
      expect(updatedConversation.epoch).toEqual(newEpoch);
    });

    it('should inject a system message if conversation protocol changed to mls during a call', async () => {
      const conversation = _generateConversation();
      const selfUser = generateUser();
      conversation.selfUser(selfUser);
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);
      const newProtocol = CONVERSATION_PROTOCOL.MLS;

      const mockedProtocolUpdateEventResponse = {
        data: {
          protocol: newProtocol,
        },
        qualified_conversation: conversation.qualifiedId,
        time: '2020-10-13T14:00:00.000Z',
        type: CONVERSATION_EVENT.PROTOCOL_UPDATE,
      } as ConversationProtocolUpdateEvent;

      vi.spyOn(conversationRepository['conversationService'], 'saveConversationStateInDb').mockResolvedValue({} as any);
      vi.spyOn(conversationRepository['conversationService'], 'updateConversationProtocol').mockResolvedValueOnce(
        mockedProtocolUpdateEventResponse,
      );

      const newCipherSuite = 1;
      const newEpoch = 2;
      const mockedConversationResponse = generateAPIConversation({
        protocol: newProtocol,
        overwites: {cipher_suite: newCipherSuite, epoch: newEpoch},
      });
      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        mockedConversationResponse,
      );

      const injectEventMock = vi
        .spyOn(conversationRepository['eventRepository'], 'injectEvent')
        .mockImplementation(vi.fn());
      vi.spyOn(conversationRepository['callingRepository'], 'findCall').mockReturnValue({
        isActive: () => {
          return true;
        },
      } as any);

      await conversationRepository.updateConversationProtocol(conversation, newProtocol);

      expect(injectEventMock.mock.calls).toEqual([
        [mockedProtocolUpdateEventResponse, EventRepository.SOURCE.BACKEND_RESPONSE],
        [expect.objectContaining({type: ClientEvent.CONVERSATION.MLS_MIGRATION_ONGOING_CALL})],
      ]);
    });

    it("should NOT inject a system message if conversation protocol changed to mls if we're not atively participating in a call", async () => {
      const conversation = _generateConversation();
      const selfUser = generateUser();
      conversation.selfUser(selfUser);
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);
      const newProtocol = CONVERSATION_PROTOCOL.MLS;

      const mockedProtocolUpdateEventResponse = {
        data: {
          protocol: newProtocol,
        },
        qualified_conversation: conversation.qualifiedId,
        time: '2020-10-13T14:00:00.000Z',
        type: CONVERSATION_EVENT.PROTOCOL_UPDATE,
      } as ConversationProtocolUpdateEvent;

      vi.spyOn(conversationRepository['conversationService'], 'saveConversationStateInDb').mockResolvedValue({} as any);
      vi.spyOn(conversationRepository['conversationService'], 'updateConversationProtocol').mockResolvedValueOnce(
        mockedProtocolUpdateEventResponse,
      );

      const newCipherSuite = 1;
      const newEpoch = 2;
      const mockedConversationResponse = generateAPIConversation({
        protocol: newProtocol,
        overwites: {cipher_suite: newCipherSuite, epoch: newEpoch},
      });
      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        mockedConversationResponse,
      );

      const injectEventMock = vi
        .spyOn(conversationRepository['eventRepository'], 'injectEvent')
        .mockImplementation(vi.fn());
      vi.spyOn(conversationRepository['callingRepository'], 'findCall').mockReturnValue({
        isActive: () => {
          return false;
        },
      } as any);

      await conversationRepository.updateConversationProtocol(conversation, newProtocol);

      expect(injectEventMock).toHaveBeenCalledWith(
        mockedProtocolUpdateEventResponse,
        EventRepository.SOURCE.BACKEND_RESPONSE,
      );

      expect(injectEventMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('addUsers', () => {
    it('should add users to proteus conversation', async () => {
      const conversation = _generateConversation();
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

      const usersToAdd = [generateUser(), generateUser()];

      const coreConversationService = getCoreConversationServiceForTest();
      vi.spyOn(coreConversationService, 'addUsersToProteusConversation').mockResolvedValue({});

      await conversationRepository.addUsers(conversation, usersToAdd);
      expect(coreConversationService.addUsersToProteusConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        qualifiedUsers: usersToAdd.map(user => {
          return user.qualifiedId;
        }),
      });
    });

    it('should add users to mls group of mixed conversation', async () => {
      const mockedGroupId = `mockedGroupId`;
      const conversation = _generateConversation({
        protocol: CONVERSATION_PROTOCOL.MIXED,
        groupId: mockedGroupId,
      });
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

      const usersToAdd = [generateUser(), generateUser()];

      const coreConversationService = getCoreConversationServiceForTest();
      vi.spyOn(coreConversationService, 'addUsersToMLSConversation');
      vi.spyOn(coreConversationService, 'addUsersToProteusConversation').mockResolvedValueOnce({});

      await conversationRepository.addUsers(conversation, usersToAdd);
      expect(coreConversationService.addUsersToProteusConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        qualifiedUsers: usersToAdd.map(user => {
          return user.qualifiedId;
        }),
      });
      expect(coreConversationService.addUsersToMLSConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        qualifiedUsers: usersToAdd.map(user => {
          return user.qualifiedId;
        }),
        groupId: mockedGroupId,
      });
    });

    it('should add users to mls group of mls conversation', async () => {
      const mockedGroupId = `mockedGroupId`;
      const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS, groupId: mockedGroupId});
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

      const usersToAdd = [generateUser(), generateUser()];

      const coreConversationService = getCoreConversationServiceForTest();
      vi.spyOn(coreConversationService, 'addUsersToMLSConversation').mockResolvedValue({
        conversation: generateAPIConversation({id: conversation.qualifiedId}),
      });

      await conversationRepository.addUsers(conversation, usersToAdd);
      expect(coreConversationService.addUsersToMLSConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        qualifiedUsers: usersToAdd.map(user => {
          return user.qualifiedId;
        }),
        groupId: mockedGroupId,
      });
    });
  });

  describe('removeMembers', () => {
    it.each([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MIXED])(
      'should remove member from %s conversation',
      async protocol => {
        const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

        const conversation = _generateConversation({protocol});

        const selfUser = generateUser();
        conversation.selfUser(selfUser);

        const user1 = generateUser();
        const user2 = generateUser();

        conversation.participating_user_ets([user1, user2]);

        const coreConversationService = getCoreConversationServiceForTest();

        vi.spyOn(conversationRepository['eventRepository'], 'injectEvent').mockImplementation(vi.fn());

        await conversationRepository.removeMembers(conversation, [user1.qualifiedId]);

        expect(coreConversationService.removeUserFromConversation).toHaveBeenCalledWith(
          conversation.qualifiedId,
          user1.qualifiedId,
        );
      },
    );

    it('should remove member from mls conversation', async () => {
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);

      const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS});

      const selfUser = generateUser();
      conversation.selfUser(selfUser);

      const user1 = generateUser();
      const user2 = generateUser();

      conversation.participating_user_ets([user1, user2]);

      const coreConversationService = getCoreConversationServiceForTest();

      vi.spyOn(coreConversationService, 'removeUsersFromMLSConversation').mockResolvedValueOnce(
        {} as BackendConversation,
      );
      vi.spyOn(conversationRepository['eventRepository'], 'injectEvent').mockImplementation(vi.fn());

      vi.spyOn(coreConversationService, 'removeUsersFromMLSConversation').mockResolvedValueOnce(
        {} as BackendConversation,
      );
      await conversationRepository.removeMembers(conversation, [user1.qualifiedId]);

      expect(coreConversationService.removeUsersFromMLSConversation).toHaveBeenCalledWith({
        conversationId: conversation.qualifiedId,
        qualifiedUserIds: [user1.qualifiedId],
        groupId: conversation.groupId,
      });
    });
  });

  describe('fetchBackendConversationEntityById', () => {
    it('returns backend conversation entity on success', async () => {
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);
      const qualifiedId = {id: 'test-id', domain: 'test-domain'};
      const backendConversation = generateAPIConversation({id: qualifiedId});

      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockResolvedValueOnce(
        backendConversation,
      );

      const result = await conversationRepository.fetchBackendConversationEntityById(qualifiedId);
      expect(result).toBe(backendConversation);
    });

    it('throws and logs error when backend call fails', async () => {
      const conversationRepository = await exposeConversationRepositoryForTest(testFactory);
      const qualifiedId = {id: 'test-id', domain: 'test-domain'};
      const error = new Error('Backend error');

      vi.spyOn(conversationRepository['conversationService'], 'getConversationById').mockRejectedValueOnce(error);

      const loggerSpy = vi.spyOn(conversationRepository['logger'], 'error').mockReturnValue(undefined);

      await expect(conversationRepository.fetchBackendConversationEntityById(qualifiedId)).rejects.toThrow(error);
      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to get conversation from backend'));
    });
  });
});

describe('leaveConversation', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it.each([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MIXED, CONVERSATION_PROTOCOL.MLS])(
    'should leave %s conversation',
    async protocol => {
      const [conversationRepository, {userState, core, eventRepository}] =
        buildConversationRepository(translateForTest);

      const conversation = _generateConversation({protocol});

      const selfUser = generateUser();
      conversation.selfUser(selfUser);

      userState.self(selfUser);

      conversation.participating_user_ets([generateUser(), generateUser()]);

      const removeUserFromConversationSpy = vi.spyOn(
        getConversationServiceFromCoreForTest(core),
        'removeUserFromConversation',
      );

      const injectEventsSpy = vi.spyOn(eventRepository, 'injectEvents');

      await conversationRepository.leaveConversation(conversation);

      expect(removeUserFromConversationSpy).toHaveBeenCalledWith(conversation.qualifiedId, selfUser.qualifiedId);
      expect(injectEventsSpy).toHaveBeenCalled();
    },
  );
});

describe('deleteConversation', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it('should delete conversation on backend and locally', async () => {
    const [conversationRepository, {teamState, conversationState, conversationService}] =
      buildConversationRepository(translateForTest);
    const teamId = createUuid();

    teamState.team({id: teamId} as any);
    const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS});

    const deleteConversationSpy = vi.spyOn(conversationService, 'deleteConversation');
    const deleteConversationFromDbSpy = vi.spyOn(conversationService, 'deleteConversationFromDb');
    const wipeMLSCapableConversationSpy = vi.spyOn(conversationService, 'wipeMLSCapableConversation');

    conversationState.conversations([conversation]);
    await conversationRepository.deleteConversation(conversation);

    expect(deleteConversationSpy).toHaveBeenCalledWith(teamId, conversation.id);

    expect(conversationState.conversations()).toEqual([]);
    expect(deleteConversationFromDbSpy).toHaveBeenCalledWith(conversation.id);
    expect(wipeMLSCapableConversationSpy).toHaveBeenCalledWith(conversation);
  });

  it('should still delete conversation locally if it is deleted on backend already', async () => {
    const [conversationRepository, {conversationState, conversationService}] =
      buildConversationRepository(translateForTest);
    const teamId = createUuid();

    vi.spyOn(conversationRepository['teamState'], 'team').mockReturnValue({id: teamId} as any);

    const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS});

    const deleteConversationSpy = vi
      .spyOn(conversationService, 'deleteConversation')
      .mockRejectedValueOnce(new BackendError('Conversation not found', BackendErrorLabel.NO_CONVERSATION));

    const deleteConversationFromDbSpy = vi
      .spyOn(conversationService, 'deleteConversationFromDb')
      .mockReturnValue(undefined as any);
    const wipeMLSCapableConversationSpy = vi.spyOn(conversationService, 'wipeMLSCapableConversation');

    conversationState.conversations([conversation]);
    await conversationRepository.deleteConversation(conversation);

    expect(deleteConversationSpy).toHaveBeenCalledWith(teamId, conversation.id);

    expect(conversationState.conversations()).toEqual([]);
    expect(deleteConversationFromDbSpy).toHaveBeenCalledWith(conversation.id);
    expect(wipeMLSCapableConversationSpy).toHaveBeenCalledWith(conversation);
  });
});

describe('Proteus session reset', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it('routes incoming session resets to the conversation timeline', async () => {
    const [repository] = buildConversationRepository(translateForTest);
    const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.PROTEUS});
    const event = {
      type: CONVERSATION.SESSION_RESET as const,
      id: 'reset-id',
      conversation: conversation.id,
      from: 'resetting-user',
      time: '2026-09-18T09:00:00.000Z',
    };
    const addEvent = vi.spyOn(repository as any, 'addEventToConversation').mockResolvedValue({});

    await repository['reactToConversationEvent'](conversation, event, EventSource.WEBSOCKET);

    expect(addEvent).toHaveBeenCalledWith(conversation, event);
  });
});

describe('onMLSResetMessage', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should handle MLS reset message by updating groupId & epoch of the conversation and deleting the old groupId from core crypto', async () => {
    const [conversationRepository, {conversationState, conversationService, core}] =
      buildConversationRepository(translateForTest);

    const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS, groupId: 'old-group-id'});

    conversationState.conversations([conversation]);

    const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_700_000_000_000) * 1_000n});
    const mlsResetEvent: ConversationMLSResetEvent = {
      type: CONVERSATION_EVENT.MLS_RESET,
      time: clock.currentDate.toISOString(),
      from: 'user-id',
      conversation: conversation.id,
      qualified_conversation: conversation.qualifiedId,
      data: {
        new_group_id: 'new-group-id',
        group_id: 'old-group-id',
      },
    };

    const coreConversationService = getConversationServiceFromCoreForTest(core);
    vi.spyOn(coreConversationService, 'wipeMLSConversation').mockReturnValue(Promise.resolve(undefined));
    vi.spyOn(coreConversationService, 'mlsGroupExistsLocally').mockReturnValue(Promise.resolve(false));
    const addEventSpy = vi.spyOn(conversationRepository as any, 'addEventToConversation').mockResolvedValue({});
    const updatePropertiesSpy = vi.spyOn(ConversationMapper, 'updateProperties');
    const saveConversationStateInDbSpy = vi.spyOn(conversationService, 'saveConversationStateInDb');

    await (conversationRepository as any).onMLSResetMessage(conversation, mlsResetEvent);

    expect(updatePropertiesSpy).toHaveBeenCalledWith(conversation, {
      groupId: 'new-group-id',
      epoch: 0,
    });
    expect(saveConversationStateInDbSpy).toHaveBeenCalledWith(conversation);
    expect(addEventSpy).not.toHaveBeenCalled();
  });

  it('Should get epoch from core crypto if new groupId already exists locally', async () => {
    const [conversationRepository, {conversationState, conversationService, core}] =
      buildConversationRepository(translateForTest);

    const conversation = _generateConversation({protocol: CONVERSATION_PROTOCOL.MLS, groupId: 'old-group-id'});
    conversation.epoch = 1;

    conversationState.conversations([conversation]);

    const clock = createDeterministicClock({initialUnixEpochMicroseconds: BigInt(1_700_000_000_000) * 1_000n});
    const mlsResetEvent: ConversationMLSResetEvent = {
      type: CONVERSATION_EVENT.MLS_RESET,
      time: clock.currentDate.toISOString(),
      from: 'user-id',
      conversation: conversation.id,
      qualified_conversation: conversation.qualifiedId,
      data: {
        new_group_id: 'new-group-id',
        group_id: 'old-group-id',
      },
    };

    const coreConversationService = getConversationServiceFromCoreForTest(core);
    vi.spyOn(coreConversationService, 'wipeMLSConversation').mockReturnValue(Promise.resolve(undefined));
    vi.spyOn(coreConversationService, 'mlsGroupExistsLocally').mockReturnValue(Promise.resolve(true));
    vi.spyOn(getMlsServiceForTest(core), 'getEpoch').mockReturnValue(Promise.resolve(5n));

    const addEventSpy = vi.spyOn(conversationRepository as any, 'addEventToConversation').mockResolvedValue({});
    const updatePropertiesSpy = vi.spyOn(ConversationMapper, 'updateProperties');
    const saveConversationStateInDbSpy = vi.spyOn(conversationService, 'saveConversationStateInDb');

    await (conversationRepository as any).onMLSResetMessage(conversation, mlsResetEvent);

    expect(updatePropertiesSpy).toHaveBeenCalledWith(conversation, {
      groupId: 'new-group-id',
      epoch: 5,
    });
    expect(saveConversationStateInDbSpy).toHaveBeenCalledWith(conversation);
    expect(addEventSpy).not.toHaveBeenCalled();
    expect(conversation.epoch).toBe(5);
  });
});

describe('translation migration', () => {
  beforeEach(unsubscribeConversationRepositoryEventsFromPreviousTest);

  it('passes injected translate to conversation label modal copy', () => {
    const translate = ((translationKey: string) => {
      return `translated:${translationKey}`;
    }) as Translate;
    const [conversationRepository] = buildConversationRepository(translate);
    const showModalSpy = vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
      return undefined;
    });

    conversationRepository.conversationLabelRepository.addConversationToNewLabel(
      new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest),
    );

    expect(showModalSpy).toHaveBeenCalledTimes(1);

    const [, modalOptions] = showModalSpy.mock.calls[0];
    assertNotNullOrUndefined(modalOptions.primaryAction);
    assertNotNullOrUndefined(modalOptions.text);
    expect(modalOptions.primaryAction.text).toBe('translated:modalCreateFolderAction');
    expect(modalOptions.text.closeBtnLabel).toBe('translated:modalNewFolderCloseBtn');
    expect(modalOptions.text.input).toBe('translated:modalCreateFolderPlaceholder');
    expect(modalOptions.text.message).toBe('translated:modalCreateFolderMessage');
    expect(modalOptions.text.title).toBe('translated:modalCreateFolderHeadline');
  });

  it('passes injected translate to access code error modals', async () => {
    const translate = ((translationKey: string) => {
      return `translated:${translationKey}`;
    }) as Translate;
    const [conversationRepository, {conversationService}] = buildConversationRepository(translate);
    const showModalSpy = vi.spyOn(PrimaryModal, 'show').mockImplementation(() => {
      return undefined;
    });
    const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    conversationService.getConversationCode = vi.fn().mockRejectedValue(new Error('boom'));

    await conversationRepository.stateHandler.getAccessCode(conversation);

    expect(showModalSpy).toHaveBeenCalled();

    const matchingCall = showModalSpy.mock.calls.find(([, modalOptions]) => {
      return modalOptions.text?.message === 'translated:modalConversationGuestOptionsGetCodeMessage';
    });

    expect(matchingCall).toBeDefined();
  });
});

// eslint-disable-next-line vitest/require-top-level-describe -- Restore spies used by any suite in this file.
afterEach(vi.restoreAllMocks);
