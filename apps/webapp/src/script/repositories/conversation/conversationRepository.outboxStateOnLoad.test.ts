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

import 'fake-indexeddb/auto';

import '../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {CONVERSATION_TYPE} from '../../apiClient/conversation/conversation';
import {StatusType} from '../../message/statusType';
import {requireValueForTest} from '../../page/testSupport/rootContextTestSupport';
import {createCoreTestFixture} from '../../util/test/createCoreTestFixture';
import {StorageSchemata} from '../storage/storageSchemata';

import {generateConversation} from '../../../../test/helper/conversationGenerator';
import {createMessageAddEvent} from '../../../../test/helper/eventGenerator';
import {TestFactory} from '../../../../test/helper/testFactory';
import {generateUser} from '../../../../test/helper/userGenerator';
import {expectFireAndForgetInvokerErrorsForTest} from '../../commons/util/testUtils';

describe('the outbox state of messages loaded when a conversation is opened', () => {
  let testFactory: TestFactory;
  let requestedUrls: string[] = [];
  let expectedConversationUrl: string | undefined;

  beforeEach(async () => {
    testFactory = new TestFactory(createCoreTestFixture({backendFeatures: {isFederated: false}}));
    requestedUrls = [];
    testFactory.getApiClientForTest().transport.http.client.defaults.adapter = async config => {
      if (expectedConversationUrl === undefined) {
        throw new Error('A conversation request started before the expected conversation URL was set');
      }

      if (config.url !== expectedConversationUrl) {
        throw new Error(`Unexpected API request: ${config.url ?? ''}`);
      }

      requestedUrls.push(config.url ?? '');

      return {config, data: {}, headers: {}, status: 200, statusText: 'OK'};
    };
    await testFactory.exposeConversationActors();
  });

  afterEach(async () => {
    testFactory.dispose();
    await expectFireAndForgetInvokerErrorsForTest(testFactory.getFireAndForgetInvokerForTest());
    expect(requestedUrls).toEqual([expectedConversationUrl]);
  });

  it('shows a message that still waits in the paused outbox as pending, without another change of its operation', async () => {
    const conversationRepository = requireValueForTest(testFactory.conversation_repository);
    const messageRepository = requireValueForTest(testFactory.message_repository);
    const selfUser = generateUser();
    selfUser.isMe = true;
    vi.spyOn(conversationRepository['userState'], 'self').mockReturnValue(selfUser);
    vi.spyOn(conversationRepository['userRepository'], 'getUserById').mockResolvedValue(selfUser);
    const conversation = generateConversation({type: CONVERSATION_TYPE.REGULAR});
    expectedConversationUrl = `/conversations/${conversation.qualifiedId.domain}/${conversation.id}`;
    const waiting = createMessageAddEvent({
      text: 'written offline',
      overrides: {conversation: conversation.id, from: selfUser.id, status: StatusType.SENDING},
    });
    const sent = createMessageAddEvent({
      text: 'sent before',
      overrides: {conversation: conversation.id, from: selfUser.id, status: StatusType.SENT},
    });
    for (const event of [sent, waiting]) {
      await conversationRepository['eventService'].storageService.save(
        StorageSchemata.OBJECT_STORE.EVENTS,
        undefined as unknown as string,
        event,
      );
    }
    vi.spyOn(messageRepository, 'getOutboxState').mockImplementation(messageId => {
      return messageId === waiting.id ? 'pending' : undefined;
    });

    const loaded = await conversationRepository.getPrecedingMessages(conversation);

    const outboxStates = Object.fromEntries(
      loaded.map(message => {
        return [message.id, message.outboxState()];
      }),
    );
    expect(outboxStates).toEqual({[waiting.id]: 'pending', [sent.id]: undefined});
  });
});
