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

import {CONVERSATION_PROTOCOL} from '@wireapp/api-client/lib/team';
import {container} from 'tsyringe';
import {ConversationRepository} from 'Repositories/conversation/ConversationRepository';
import {ConversationStatus} from 'Repositories/conversation/ConversationStatus';
import {Conversation} from 'Repositories/entity/Conversation';
import {User} from 'Repositories/entity/User';
import {translateForTest} from 'Util/test/translateForTest';
import {initialiseMLSMigrationFlow} from './MLSMigration';
import {MLSMigrationStatus} from './migrationStatus';
import {initialiseMigrationOfProteusConversations, joinUnestablishedMixedConversations} from './migrationInitialiser';
import {finaliseMigrationOfMixedConversations} from './migrationFinaliser';

jest.mock('../isMLSSupportedByEnvironment', () => ({isMLSSupportedByEnvironment: async () => true}));
jest.mock('./migrationInitialiser', () => ({
  initialiseMigrationOfProteusConversations: jest.fn(),
  joinUnestablishedMixedConversations: jest.fn(),
}));
jest.mock('./migrationFinaliser', () => ({finaliseMigrationOfMixedConversations: jest.fn()}));

describe('automatic MLS migration membership', () => {
  afterEach(() => jest.restoreAllMocks());

  it('skips past-member conversations on startup and after membership changes on daily checks', async () => {
    const selfUser = new User('self', 'wire.test', translateForTest);
    selfUser.supportedProtocols([CONVERSATION_PROTOCOL.MLS]);
    const conversations = [
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.MIXED,
      CONVERSATION_PROTOCOL.PROTEUS,
      CONVERSATION_PROTOCOL.MIXED,
    ].map((protocol, index) => {
      return new Conversation(String(index), 'wire.test', protocol, translateForTest);
    });
    conversations[2].status(ConversationStatus.PAST_MEMBER);
    conversations[3].status(ConversationStatus.PAST_MEMBER);
    const registerTask = jest.fn();
    jest.spyOn(container, 'resolve').mockReturnValue({recurringTaskScheduler: {registerTask}});
    const conversationRepository = {
      getAllGroupConversations: () => conversations,
      updateConversationProtocol: jest.fn(),
    } as unknown as ConversationRepository;

    await initialiseMLSMigrationFlow({
      selfUser,
      conversationRepository,
      getTeamMLSMigrationStatus: () => MLSMigrationStatus.ONGOING,
      refreshAllKnownUsers: async () => {},
    });
    expect(initialiseMigrationOfProteusConversations).toHaveBeenLastCalledWith(
      conversations.slice(0, 2),
      selfUser.qualifiedId,
      conversationRepository,
    );
    expect(joinUnestablishedMixedConversations).toHaveBeenLastCalledWith(
      conversations.slice(0, 2),
      conversationRepository,
      selfUser.qualifiedId,
      expect.anything(),
    );
    expect(finaliseMigrationOfMixedConversations).toHaveBeenLastCalledWith(
      conversations.slice(0, 2),
      conversationRepository.updateConversationProtocol,
      expect.any(Function),
    );

    conversations[1].status(ConversationStatus.PAST_MEMBER);
    await registerTask.mock.calls[0][0].task();
    expect(initialiseMigrationOfProteusConversations).toHaveBeenLastCalledWith(
      [conversations[0]],
      selfUser.qualifiedId,
      conversationRepository,
    );
    expect(joinUnestablishedMixedConversations).toHaveBeenLastCalledWith(
      [conversations[0]],
      conversationRepository,
      selfUser.qualifiedId,
      expect.anything(),
    );
    expect(finaliseMigrationOfMixedConversations).toHaveBeenLastCalledWith(
      [conversations[0]],
      conversationRepository.updateConversationProtocol,
      expect.any(Function),
    );
    expect(conversationRepository.getAllGroupConversations()).toHaveLength(4);
  });
});
