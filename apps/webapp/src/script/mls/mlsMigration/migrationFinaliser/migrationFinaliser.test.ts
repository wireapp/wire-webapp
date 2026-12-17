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

import {afterAll, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../../apiClient/conversation/conversation';
import {CONVERSATION_PROTOCOL, FEATURE_STATUS} from '../../../apiClient/team/feature/featureList.types';
import type {ObservableArray} from 'knockout';

import {MixedConversation, MLSConversation} from '../../../repositories/conversation/conversationSelectors';
import {Conversation} from '../../../repositories/entity/conversation';
import type {User} from '../../../repositories/entity/user/user';
import {TestFactory} from '../../../../../test/helper/testFactory';
import {generateUser} from '../../../../../test/helper/userGenerator';
import {createUuid} from '../../../util/uuid';

import {finaliseMigrationOfMixedConversations} from './migrationFinaliser';
import {translateForTest} from '../../../util/test/translateForTest';

const createMixedConversation = (): MixedConversation => {
  const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.MIXED, translateForTest);
  const mockGroupId = 'groupId';
  conversation.groupId = mockGroupId;
  conversation.type(CONVERSATION_TYPE.REGULAR);
  return conversation as MixedConversation;
};

const changeConversationProtocolToMLS = (conversation: MixedConversation): MLSConversation => {
  return {
    ...conversation,
    protocol: CONVERSATION_PROTOCOL.MLS,
  } as MLSConversation;
};

const injectParticipantsIntoConversation = (
  conversation: Conversation,
  {doAllSupportMLS}: {doAllSupportMLS: boolean},
): ObservableArray<User> => {
  const usersSupportingMLS = Array(5)
    .fill(0)
    .map(() => {
      const user = generateUser({id: createUuid(), domain: 'test.wire.test'}, {assets: []});
      user.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS, CONVERSATION_PROTOCOL.MLS]);
      return user;
    });

  if (!doAllSupportMLS) {
    const userNotSupportingMLS = generateUser({id: createUuid(), domain: 'test.wire.test'}, {assets: []});
    userNotSupportingMLS.supportedProtocols([CONVERSATION_PROTOCOL.PROTEUS]);
    return conversation.participating_user_ets([...usersSupportingMLS, userNotSupportingMLS]);
  }

  return conversation.participating_user_ets(usersSupportingMLS);
};

const testFactory = new TestFactory();

describe('finaliseMigrationOfMixedConversations', () => {
  afterAll(() => {
    testFactory.dispose();
  });

  it('should finalise when finaliseRegardlessAfter date arrived', async () => {
    const conversationRepository = await testFactory.exposeConversationActors();
    const teamRepository = await testFactory.exposeTeamActors();

    const mixedConversation = createMixedConversation();
    const mlsConversation = changeConversationProtocolToMLS(mixedConversation);

    vi.spyOn(teamRepository['teamState'], 'teamFeatures').mockReturnValueOnce({
      mlsMigration: {
        status: FEATURE_STATUS.ENABLED,
        config: {
          startTime: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7).toISOString(), //week before
          finaliseRegardlessAfter: new Date().toISOString(),
        },
      },
    });

    vi.spyOn(conversationRepository, 'updateConversationProtocol').mockResolvedValueOnce(mlsConversation);

    await finaliseMigrationOfMixedConversations(
      [mixedConversation],
      conversationRepository.updateConversationProtocol,
      teamRepository.getTeamMLSMigrationStatus,
    );

    expect(conversationRepository.updateConversationProtocol).toHaveBeenCalledWith(
      mixedConversation,
      CONVERSATION_PROTOCOL.MLS,
    );
  });

  it('should finalise when all conversation participants support MLS', async () => {
    const conversationRepository = await testFactory.exposeConversationActors();
    const teamRepository = await testFactory.exposeTeamActors();

    const mixedConversation = createMixedConversation();
    injectParticipantsIntoConversation(mixedConversation, {doAllSupportMLS: true});

    const mlsConversation = changeConversationProtocolToMLS(mixedConversation);

    vi.spyOn(teamRepository['teamState'], 'teamFeatures').mockReturnValueOnce({
      mlsMigration: {
        status: FEATURE_STATUS.ENABLED,
        config: {
          startTime: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7).toISOString(), //week before
          finaliseRegardlessAfter: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString(), //week after
        },
      },
    });

    vi.spyOn(conversationRepository, 'updateConversationProtocol').mockResolvedValueOnce(mlsConversation);

    await finaliseMigrationOfMixedConversations(
      [mixedConversation],
      conversationRepository.updateConversationProtocol,
      teamRepository.getTeamMLSMigrationStatus,
    );

    expect(conversationRepository.updateConversationProtocol).toHaveBeenCalledWith(
      mixedConversation,
      CONVERSATION_PROTOCOL.MLS,
    );
  });

  it('should not be finalized if none of the requirements are met', async () => {
    const conversationRepository = await testFactory.exposeConversationActors();
    const teamRepository = await testFactory.exposeTeamActors();

    const mixedConversation = createMixedConversation();
    injectParticipantsIntoConversation(mixedConversation, {doAllSupportMLS: false});

    vi.spyOn(teamRepository['teamState'], 'teamFeatures').mockReturnValueOnce({
      mlsMigration: {
        status: FEATURE_STATUS.ENABLED,
        config: {
          startTime: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7).toISOString(), //week before
          finaliseRegardlessAfter: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString(), //week after
        },
      },
    });

    vi.spyOn(conversationRepository, 'updateConversationProtocol');

    await finaliseMigrationOfMixedConversations(
      [mixedConversation],
      conversationRepository.updateConversationProtocol,
      teamRepository.getTeamMLSMigrationStatus,
    );

    expect(conversationRepository.updateConversationProtocol).not.toHaveBeenCalled();
  });
});
