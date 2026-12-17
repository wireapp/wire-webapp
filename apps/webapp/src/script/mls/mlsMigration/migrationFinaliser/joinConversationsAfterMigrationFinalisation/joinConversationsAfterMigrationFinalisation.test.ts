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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {
  CONVERSATION_TYPE,
  CONVERSATION_ACCESS,
  CONVERSATION_ACCESS_ROLE,
} from '../../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {result, task} from 'true-myth';
import {container} from 'tsyringe';

import {ConversationDatabaseData, ConversationMapper} from '../../../../repositories/conversation/conversationMapper';
import type {Conversation as ConversationEntity} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {Core} from '../../../../service/coreSingleton';
import {requireValueForTest} from '../../../../page/testSupport/rootContextTestSupport';
import {TestFactory} from '../../../../../../test/helper/testFactory';
import {translate} from '../../../../util/localizerUtil/translate';
import {createUuid} from '../../../../util/uuid';

import {joinConversationsAfterMigrationFinalisation} from './joinConversationsAfterMigrationFinalisation';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createCoreTestFixture} from '../../../../util/test/createCoreTestFixture';

function getConversationServiceForTest(core: Core): NonNullable<NonNullable<Core['service']>['conversation']> {
  const service = requireValueForTest(core.service);

  return requireValueForTest(service.conversation);
}

const createMockedDBConversationEntry = (
  id: string,
  domain: string,
  initialProtocol: CONVERSATION_PROTOCOL,
  protocol: CONVERSATION_PROTOCOL,
  type: CONVERSATION_TYPE,
): ConversationDatabaseData => {
  return {
    access: [CONVERSATION_ACCESS.INVITE, CONVERSATION_ACCESS.CODE],
    access_role: [
      CONVERSATION_ACCESS_ROLE.TEAM_MEMBER,
      CONVERSATION_ACCESS_ROLE.NON_TEAM_MEMBER,
      CONVERSATION_ACCESS_ROLE.GUEST,
      CONVERSATION_ACCESS_ROLE.SERVICE,
    ],
    accessRole: [
      CONVERSATION_ACCESS_ROLE.TEAM_MEMBER,
      CONVERSATION_ACCESS_ROLE.NON_TEAM_MEMBER,
      CONVERSATION_ACCESS_ROLE.GUEST,
      CONVERSATION_ACCESS_ROLE.SERVICE,
    ],
    archived_state: false,
    archived_timestamp: 0,
    cipher_suite: 1,
    cleared_timestamp: 0,
    creator: 'ab10dc82-4846-4200-aee4-13254cdde9aa',
    domain,
    ephemeral_timer: 0,
    epoch: 3,
    global_message_timer: 0,
    group_id: 'AAEAAGzYgfBo4k5Eti33a4ZZ78cAYW50YS53aXJlLmxpbms=',
    id,
    initial_protocol: initialProtocol,
    is_guest: false,
    last_event_timestamp: 1688640266515,
    last_read_timestamp: 1688640266515,
    last_server_timestamp: 1688640266515,
    legal_hold_status: 1,
    muted_state: 0,
    muted_timestamp: 0,
    name: 'siema siema',
    others: ['5cb88781-164d-4d9f-94e2-87294fb4d63c'],
    protocol,
    readonly_state: null,
    qualified_others: [
      {
        domain: 'anta.wire.link',
        id: '5cb88781-164d-4d9f-94e2-87294fb4d63c',
      },
    ],
    receipt_mode: 1,
    roles: {
      'ab10dc82-4846-4200-aee4-13254cdde9aa': 'wire_admin',
      '5cb88781-164d-4d9f-94e2-87294fb4d63c': 'wire_member',
    },
    status: 0,
    team_id: 'b87a286f-8416-4a7c-a061-ba697963d9f4',
    type,
    verification_state: 0,
    accessModes: [CONVERSATION_ACCESS.INVITE, CONVERSATION_ACCESS.CODE],
    message_timer: 0,
    mlsVerificationState: 0,
  };
};

const createConversation = (
  id: string,
  domain: string,
  initialProtocol: CONVERSATION_PROTOCOL,
  protocol: CONVERSATION_PROTOCOL,
  type: CONVERSATION_TYPE,
  selfUser: User,
  groupId?: string,
): ConversationEntity => {
  const conversationRecord = createMockedDBConversationEntry(id, domain, initialProtocol, protocol, type);

  const [conversation] = ConversationMapper.mapConversations([conversationRecord], 1, translate);
  conversation.type(type);

  if (protocol === CONVERSATION_PROTOCOL.MLS) {
    conversation.groupId = groupId;
  }

  conversation.selfUser(selfUser);

  return conversation;
};

const mockSafeEpoch = (core: Core): void => {
  (core.service?.mls as unknown as {getSafeEpoch: Mock}).getSafeEpoch = vi.fn().mockResolvedValue(task.resolve(1));
};

describe('joinConversationsAfterMigrationFinalisation', () => {
  afterEach(() => {
    testFactory.dispose();
  });

  let testFactory: TestFactory;

  beforeEach(() => {
    testFactory = new TestFactory(
      createCoreTestFixture({
        backendFeatures: {isFederated: false},
        service: {
          mls: {getSafeEpoch: vi.fn(), scheduleKeyMaterialRenewal: vi.fn()},
          conversation: {mlsGroupExistsLocally: vi.fn(), joinByExternalCommit: vi.fn()},
        },
      }),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
    container.clearInstances();
  });

  it('Should join MLS groups of group conversations and call onSuccess callback after successful join', async () => {
    const mockCore = container.resolve(Core);
    mockSafeEpoch(mockCore);

    vi.spyOn(getConversationServiceForTest(mockCore), 'mlsGroupExistsLocally').mockResolvedValue(false);

    const conversationId = 'conversation1';
    const mockDomain = 'anta.wire.link';
    const conversationGroupId = 'groupId1';
    const selfUser = new User(createUuid(), '', translateForTest);

    const mockedConversation = createConversation(
      conversationId,
      mockDomain,
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.MLS,
      CONVERSATION_TYPE.REGULAR,
      selfUser,
      conversationGroupId,
    );

    const onSuccess = vi.fn();
    const conversationRepository = await testFactory.exposeConversationActors();
    vi.spyOn(
      (conversationRepository as unknown as {conversationService: {getSafeConversationById: Mock}}).conversationService,
      'getSafeConversationById',
    ).mockReturnValue(task.fromResult(result.ok({epoch: 1})));

    await joinConversationsAfterMigrationFinalisation({
      conversations: [mockedConversation],
      conversationRepository,
      core: mockCore,
      onSuccess,
    });

    expect(mockCore.service?.conversation.joinByExternalCommit).toHaveBeenCalledWith({
      domain: mockDomain,
      id: conversationId,
    });

    expect(onSuccess).toHaveBeenCalledWith(mockedConversation);
  });

  it('Should ignore other type of conversations (e.g. 1:1)', async () => {
    const mockCore = container.resolve(Core);
    mockSafeEpoch(mockCore);

    vi.spyOn(getConversationServiceForTest(mockCore), 'mlsGroupExistsLocally').mockResolvedValue(false);

    const conversationId = 'conversation1';
    const mockDomain = 'anta.wire.link';
    const conversationGroupId = 'groupId1';
    const selfUser = new User(createUuid(), '', translateForTest);

    const mockedConversations = createConversation(
      conversationId,
      mockDomain,
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.MLS,
      CONVERSATION_TYPE.ONE_TO_ONE,
      selfUser,
      conversationGroupId,
    );

    const onSuccess = vi.fn();

    const conversationRepository = await testFactory.exposeConversationActors();

    await joinConversationsAfterMigrationFinalisation({
      conversations: [mockedConversations],
      conversationRepository,
      core: mockCore,
      onSuccess,
    });

    expect(mockCore.service?.conversation.joinByExternalCommit).not.toHaveBeenCalled();

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('Should not join MLS conversation that was already MLS in the store', async () => {
    const mockCore = container.resolve(Core);
    mockSafeEpoch(mockCore);

    vi.spyOn(getConversationServiceForTest(mockCore), 'mlsGroupExistsLocally').mockResolvedValue(false);

    const conversationId = 'conversation1';
    const mockDomain = 'anta.wire.link';
    const conversationGroupId = 'groupId1';
    const selfUser = new User(createUuid(), '', translateForTest);

    const mockedConversation = createConversation(
      conversationId,
      mockDomain,
      CONVERSATION_PROTOCOL.MLS,
      CONVERSATION_PROTOCOL.MLS,
      CONVERSATION_TYPE.REGULAR,
      selfUser,
      conversationGroupId,
    );

    const onSuccess = vi.fn();

    const conversationRepository = await testFactory.exposeConversationActors();

    await joinConversationsAfterMigrationFinalisation({
      conversations: [mockedConversation],
      conversationRepository,
      core: mockCore,
      onSuccess,
    });

    expect(mockCore.service?.conversation.joinByExternalCommit).not.toHaveBeenCalled();

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('Should not join MLS conversation if conversation was not migrated', async () => {
    const mockCore = container.resolve(Core);
    mockSafeEpoch(mockCore);

    vi.spyOn(getConversationServiceForTest(mockCore), 'mlsGroupExistsLocally').mockResolvedValue(false);

    const conversationId = 'conversation1';
    const mockDomain = 'anta.wire.link';
    const conversationGroupId = 'groupId1';
    const selfUser = new User(createUuid(), '', translateForTest);

    const mockedConversation = createConversation(
      conversationId,
      mockDomain,
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_TYPE.REGULAR,
      selfUser,
      conversationGroupId,
    );

    const onSuccess = vi.fn();

    const conversationRepository = await testFactory.exposeConversationActors();

    await joinConversationsAfterMigrationFinalisation({
      conversations: [mockedConversation],
      conversationRepository,
      core: mockCore,
      onSuccess,
    });

    expect(mockCore.service?.conversation.joinByExternalCommit).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
