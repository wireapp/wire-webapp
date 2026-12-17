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

import '../../../../../test/vitest/webappLegacyTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {container} from 'tsyringe';

import {MixedConversation, ProteusConversation} from '../../../repositories/conversation/conversationSelectors';
import {Conversation} from '../../../repositories/entity/conversation';
import {Core} from '../../../service/coreSingleton';
import {TestFactory} from '../../../../../test/helper/testFactory';
import {createUuid} from '../../../util/uuid';

import {initialiseMigrationOfProteusConversations} from './migrationInitialiser';
import {translateForTest} from '../../../util/test/translateForTest';
import {createCoreTestFixture} from '../../../util/test/createCoreTestFixture';

const selfUserId = {id: 'self-user-id', domain: 'local.wire.link'};

const createProteusConversation = (userIds: QualifiedId[] = []): ProteusConversation => {
  const conversation = new Conversation(
    createUuid(),
    'local.wire.link',
    CONVERSATION_PROTOCOL.PROTEUS,
    translateForTest,
  );
  conversation.participating_user_ids.push(...userIds);
  conversation.type(CONVERSATION_TYPE.REGULAR);
  return conversation as ProteusConversation;
};

const changeConversationProtocolToMixed = (conversation: Conversation, groupId: string): MixedConversation => {
  return {
    ...conversation,
    qualifiedId: conversation.qualifiedId,
    groupId,
    protocol: CONVERSATION_PROTOCOL.MIXED,
  } as MixedConversation;
};

describe('initialiseMigrationOfProteusConversations', () => {
  afterEach(() => {
    testFactory.dispose();
  });

  let testFactory: TestFactory;

  beforeEach(() => {
    testFactory = new TestFactory(
      createCoreTestFixture({
        backendFeatures: {isFederated: false},
        service: {conversation: {tryEstablishingMLSGroup: vi.fn()}},
      }),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
    container.clearInstances();
  });

  it('Should not try to establish MLS group if conversation was not updated to mixed', async () => {
    const proteusConversation = createProteusConversation();
    const mockedConversationRepository = await testFactory.exposeConversationActors();

    vi.spyOn(mockedConversationRepository, 'updateConversationProtocol').mockResolvedValueOnce(proteusConversation);

    await initialiseMigrationOfProteusConversations([proteusConversation], selfUserId, mockedConversationRepository);

    expect(container.resolve(Core).service?.conversation.tryEstablishingMLSGroup).not.toHaveBeenCalled();
  });

  it('Should initialise migration for proteus conversations and add other users to MLS group', async () => {
    const conversationMembers = Array(3)
      .fill(0)
      .map(() => {
        return {id: createUuid(), domain: 'local.wire.com'};
      });

    const proteusConversation = createProteusConversation(conversationMembers);

    const mockGroupId = 'niceGroupId';
    const mockedConversationRepository = await testFactory.exposeConversationActors();

    const mixedConversation = changeConversationProtocolToMixed(proteusConversation, mockGroupId);
    vi.spyOn(mockedConversationRepository, 'updateConversationProtocol').mockResolvedValueOnce(mixedConversation);

    await initialiseMigrationOfProteusConversations([proteusConversation], selfUserId, mockedConversationRepository);

    expect(mockedConversationRepository.updateConversationProtocol).toHaveBeenCalledTimes(1);
    expect(mockedConversationRepository.updateConversationProtocol).toHaveBeenCalledWith(
      proteusConversation,
      CONVERSATION_PROTOCOL.MIXED,
    );

    expect(container.resolve(Core).service?.conversation.tryEstablishingMLSGroup).toHaveBeenCalled();
  });
});
