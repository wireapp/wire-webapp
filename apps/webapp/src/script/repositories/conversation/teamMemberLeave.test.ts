/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import 'core-js/full/reflect';

import '../../../../test/runnerFixtures/teamMemberLeave.mocks';

import {afterEach, describe, expect, it, type Mocked, type MockInstance, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../apiClient/team/feature/featureList.types';
import {amplify} from 'amplify';

import type {CallingRepository} from '../calling/callingRepository';
import type {ConnectionRepository} from '../connection/connectionRepository';
import type {ConnectionState} from '../connection/connectionState';
import type {EventRepository} from '../event/eventRepository';
import {EventService} from '../event/eventService';
import type {PropertiesRepository} from '../properties/propertiesRepository';
import type {SelfRepository} from '../self/selfRepository';
import type {TeamRepository} from '../team/teamRepository';
import {TeamState} from '../team/teamState';
import type {UserRepository} from '../user/userRepository';
import {UserState} from '../user/userState';
import {generateConversation} from '../../../../test/helper/conversationGenerator';
import {generateUser} from '../../../../test/helper/userGenerator';
import {translate} from '../../util/localizerUtil/translate';
import {WebAppEvents} from '../../webAppEvents';

import {ConversationRepository} from './conversationRepository';
import type {ConversationService} from './conversationService';
import {ConversationState} from './conversationState';
import type {MessageRepository} from './messageRepository';

import {Core} from '../../service/coreSingleton';
import {serverTimeHandler} from '../../time/serverTimeHandler';
import {createExecutingFireAndForgetInvokerForTest} from '../../commons/util/testUtils';
import type {APIClient} from '../../service/apiClientSingleton';
import {EventMapper} from './eventMapper';

type TeamMemberLeaveTestDependencies = {
  readonly conversationState: ConversationState;
  readonly teamState: TeamState;
  readonly userState: UserState;
  readonly eventRepository: Mocked<Pick<EventRepository, 'eventService' | 'injectEvent' | 'injectEvents'>>;
  readonly callingRepository: CallingRepository;
  readonly userRepository: Mocked<Pick<UserRepository, 'on' | 'getUserById' | 'getUsersById'>>;
  readonly teamRepository: TeamRepository;
  readonly messageRepository: Mocked<Pick<MessageRepository, 'setClientMismatchHandler'>>;
  readonly conversationService: Mocked<
    Pick<
      ConversationService,
      | 'deleteConversation'
      | 'deleteConversationFromDb'
      | 'wipeMLSCapableConversation'
      | 'postBots'
      | 'saveConversationStateInDb'
    >
  >;
  readonly core: Core;
  readonly serverTimeHandler: typeof serverTimeHandler;
};
type TeamMemberLeaveTestFixture = readonly [ConversationRepository, TeamMemberLeaveTestDependencies];
type EventInjectFunction = EventRepository['injectEvent'];
type ClearConversationUsersFunction = ConversationRepository['clearUsersFromConversation'];
type TeamMemberLeaveSpies = {
  readonly injectSpy: MockInstance<EventInjectFunction>;
  readonly clearSpy: MockInstance<ClearConversationUsersFunction>;
};

const conversationRepositoriesForCleanup = new Set<ConversationRepository>();

function buildConversationRepository(): TeamMemberLeaveTestFixture {
  const teamState = new TeamState();
  const conversationState = new ConversationState();

  const conversationService: Mocked<
    Pick<
      ConversationService,
      | 'deleteConversation'
      | 'deleteConversationFromDb'
      | 'wipeMLSCapableConversation'
      | 'postBots'
      | 'saveConversationStateInDb'
    >
  > = {
    deleteConversation: vi.fn(),
    deleteConversationFromDb: vi.fn(),
    wipeMLSCapableConversation: vi.fn(),
    postBots: vi.fn(),
    saveConversationStateInDb: vi.fn(),
  };

  const messageRepository: Mocked<Pick<MessageRepository, 'setClientMismatchHandler'>> = {
    setClientMismatchHandler: vi.fn(),
  };

  const callingRepository = {} as CallingRepository;

  const connectionRepository: Mocked<Pick<ConnectionRepository, 'setDeleteConnectionRequestConversationHandler'>> = {
    setDeleteConnectionRequestConversationHandler: vi.fn(),
  };

  const eventRepository: Mocked<Pick<EventRepository, 'eventService' | 'injectEvent' | 'injectEvents'>> = {
    eventService: new EventService(),
    injectEvent: vi.fn(),
    injectEvents: vi.fn(),
  };

  const selfRepository: Mocked<Pick<SelfRepository, 'on'>> = {
    on: vi.fn(),
  };

  const teamRepository = {} as TeamRepository;

  const userRepository: Mocked<Pick<UserRepository, 'on' | 'getUserById' | 'getUsersById'>> = {
    on: vi.fn(),
    getUserById: vi.fn(),
    getUsersById: vi.fn(),
  };

  const propertiesRepository = {} as PropertiesRepository;
  const userState = new UserState();
  const core = {backendFeatures: {isFederated: false}} as Core;
  const connectionState = {} as ConnectionState;
  const apiClientForEventMapper = {context: undefined} as unknown as APIClient;
  const eventMapper = new EventMapper(apiClientForEventMapper, translate);

  const conversationRepository = new ConversationRepository(
    conversationService as unknown as ConversationService,
    messageRepository as unknown as MessageRepository,
    connectionRepository as unknown as ConnectionRepository,
    eventRepository as unknown as EventRepository,
    teamRepository as TeamRepository,
    userRepository as unknown as UserRepository,
    selfRepository as unknown as SelfRepository,
    propertiesRepository,
    callingRepository,
    serverTimeHandler,
    translate,
    {isMarkAsUnreadFeatureEnabled: false},
    createExecutingFireAndForgetInvokerForTest(),
    userState,
    teamState,
    conversationState,
    connectionState,
    core,
    undefined,
    eventMapper,
  );
  conversationRepositoriesForCleanup.add(conversationRepository);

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
      serverTimeHandler,
    },
  ] as const;
}

function setupTeamMemberLeaveSpies(
  conversationRepository: ConversationRepository,
  eventRepository: Mocked<Pick<EventRepository, 'injectEvent'>>,
): TeamMemberLeaveSpies {
  eventRepository.injectEvent.mockResolvedValue(undefined);
  const clearSpy = vi.spyOn(
    conversationRepository as unknown as {clearUsersFromConversation: ClearConversationUsersFunction},
    'clearUsersFromConversation',
  );

  return {injectSpy: eventRepository.injectEvent, clearSpy};
}

function unsubscribeConversationRepositoryAmplifyEvents(): void {
  conversationRepositoriesForCleanup.forEach(conversationRepository => {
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
  });
  conversationRepositoriesForCleanup.clear();
}

describe('ConversationRepository.teamMemberLeave', () => {
  afterEach(unsubscribeConversationRepositoryAmplifyEvents);

  it.each([
    [CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.PROTEUS],
    [CONVERSATION_TYPE.ONE_TO_ONE, CONVERSATION_PROTOCOL.MLS],
    [CONVERSATION_TYPE.REGULAR, CONVERSATION_PROTOCOL.PROTEUS],
    [CONVERSATION_TYPE.CONNECT, CONVERSATION_PROTOCOL.PROTEUS],
  ])('preserves deleted participants in direct conversations (%s, %s)', async (type, protocol) => {
    const [conversationRepository, dependencies] = buildConversationRepository();
    const deletedUser = generateUser(undefined, {assets: []});
    deletedUser.isDeleted = true;
    const directConversation = generateConversation({
      type,
      protocol,
      users: [deletedUser],
      overwites: {team_id: 'teamB'},
    });
    const groupConversation = generateConversation({
      name: 'Group',
      users: [generateUser(undefined, {assets: []}), deletedUser],
      overwites: {team_id: 'teamB'},
    });
    dependencies.userRepository.getUserById.mockResolvedValue(deletedUser);
    dependencies.userRepository.getUsersById.mockImplementation(async (userIds = []) => {
      return groupConversation.participating_user_ets().filter(user => {
        return userIds.some(userId => {
          return userId.id === user.id && userId.domain === user.domain;
        });
      });
    });
    dependencies.conversationState.conversations([directConversation, groupConversation]);
    const {injectSpy} = setupTeamMemberLeaveSpies(conversationRepository, dependencies.eventRepository);

    // Simulate the profile refresh discovering a deleted team member, including repeated opens.
    await conversationRepository.teamMemberLeave('teamB', deletedUser.qualifiedId, 0);
    await conversationRepository.teamMemberLeave('teamB', deletedUser.qualifiedId, 0);

    expect(directConversation.participating_user_ids()).toEqual([deletedUser.qualifiedId]);
    expect(directConversation.firstUserEntity()).toBe(deletedUser);
    expect(directConversation.isConversationWithDeletedUser()).toBe(true);
    if (type !== CONVERSATION_TYPE.CONNECT) {
      expect(directConversation.is1to1()).toBe(true);
      expect(directConversation.isReadOnlyConversation()).toBe(true);
    }
    // History has not loaded at startup; retaining the participant keeps the chat visible.
    expect(directConversation.hasContentMessages()).toBe(false);
    expect(dependencies.conversationState.visibleConversations()).toContain(directConversation);
    expect(groupConversation.participating_user_ids()).not.toContainEqual(deletedUser.qualifiedId);
    expect(injectSpy).toHaveBeenCalledTimes(1);
    expect(injectSpy).toHaveBeenCalledWith(expect.objectContaining({conversation: groupConversation.id}));
    expect(dependencies.conversationService.deleteConversation).not.toHaveBeenCalled();
    expect(dependencies.conversationService.deleteConversationFromDb).not.toHaveBeenCalled();
  });

  it('injects team leave events only for eligible conversations and cleans up groups across teams', async () => {
    const [conversationRepository, dependencies] = buildConversationRepository();
    const userA = generateUser(undefined, {assets: []});
    const userB = generateUser(undefined, {assets: []});

    dependencies.userRepository.getUserById.mockResolvedValue(userB);
    dependencies.userRepository.getUsersById.mockResolvedValue([]);

    const groupInTeamA = generateConversation({users: [userA, userB], overwites: {team_id: 'teamA'}});
    const groupInTeamB = generateConversation({users: [userA, userB], overwites: {team_id: 'teamB'}});

    dependencies.conversationState.conversations([groupInTeamA, groupInTeamB]);
    const {injectSpy, clearSpy} = setupTeamMemberLeaveSpies(conversationRepository, dependencies.eventRepository);

    await conversationRepository.teamMemberLeave('teamB', userB.qualifiedId);

    // leave event only for conversations belonging to teamB
    expect(injectSpy).toHaveBeenCalledTimes(1);
    expect(injectSpy).toHaveBeenCalledWith(expect.objectContaining({conversation: groupInTeamB.id}));

    // user is cleared from all conversations
    expect(clearSpy).toHaveBeenCalledTimes(2);
    expect(groupInTeamA.participating_user_ids()).not.toContainEqual(userB.qualifiedId);
    expect(groupInTeamB.participating_user_ids()).not.toContainEqual(userB.qualifiedId);
  });

  it("does nothing when the user doesn't participate in any conversation", async () => {
    const [conversationRepository, dependencies] = buildConversationRepository();
    const userB = generateUser(undefined, {assets: []});
    const otherUser = generateUser(undefined, {assets: []});

    dependencies.userRepository.getUserById.mockResolvedValue(userB);
    dependencies.userRepository.getUsersById.mockResolvedValue([]);

    vi.spyOn(conversationRepository, 'updateParticipatingUserEntities').mockImplementation(async conversation => {
      return conversation;
    });

    const conversationWithoutUser = generateConversation({
      users: [otherUser],
      overwites: {team_id: 'teamB'},
    });

    dependencies.conversationState.conversations([conversationWithoutUser]);

    const {injectSpy, clearSpy} = setupTeamMemberLeaveSpies(conversationRepository, dependencies.eventRepository);

    await conversationRepository.teamMemberLeave('teamB', userB.qualifiedId);

    expect(injectSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
  });

  it('gracefully handles when there are no conversations', async () => {
    const [conversationRepository, dependencies] = buildConversationRepository();
    const userB = generateUser(undefined, {assets: []});

    dependencies.userRepository.getUserById.mockResolvedValue(userB);
    dependencies.userRepository.getUsersById.mockResolvedValue([]);

    dependencies.conversationState.conversations([]);

    const {injectSpy, clearSpy} = setupTeamMemberLeaveSpies(conversationRepository, dependencies.eventRepository);

    await conversationRepository.teamMemberLeave('teamB', userB.qualifiedId);

    expect(injectSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
  });
});
