/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {afterEach, describe, expect, it, vi} from 'vitest';

import type {ProteusService} from './proteusService';

import {ClientClassification} from '../../../../apiClient/client/clientClassification';
import {Conversation} from '../../../../apiClient/conversation/conversation';
import {NewConversation} from '../../../../apiClient/conversation/newConversation';
import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';

import {MessageSendingState} from '../../../conversation/message/message.types';
import {MessageTargetMode} from '../../../conversation/conversationService/conversationService.types';
import {buildTextMessage} from '../../../conversation/message/messageBuilder';
import {buildProteusService, cleanupProteusServiceMocks} from './proteusService.mocks';

const prepareProteusService = async (): Promise<ProteusService> => {
  const [proteusService, {apiClient}] = await buildProteusService();

  vi.spyOn(apiClient.api.user, 'postListClients').mockImplementation(() => {
    return Promise.resolve({
      qualified_user_map: {
        'test-domain': {
          'test-id-1': [{class: ClientClassification.DESKTOP, id: 'test-client-id-1-user-1'}],
          'test-id-2': [
            {class: ClientClassification.DESKTOP, id: 'test-client-id-1-user-2'},
            {class: ClientClassification.PHONE, id: 'test-client-id-2-user-2'},
          ],
        },
      },
    });
  });
  vi.spyOn(apiClient.api.conversation, 'postConversation').mockImplementation(data => {
    return Promise.resolve(data as Conversation);
  });

  return proteusService;
};

describe('sendGenericMessage', () => {
  afterEach(() => {
    cleanupProteusServiceMocks();
  });

  describe('targetted messages', () => {
    it(`indicates when sending was canceled`, async () => {
      const proteusService = await prepareProteusService();

      vi.spyOn(proteusService['messageService'], 'sendMessage').mockReturnValue(
        Promise.resolve({time: '', canceled: true} as any),
      );

      const message = buildTextMessage({text: 'test'});
      const payloadBundle = await proteusService.sendMessage({
        payload: message,
        conversationId: {id: 'conv1', domain: ''},
        protocol: CONVERSATION_PROTOCOL.PROTEUS,
        targetMode: MessageTargetMode.USERS_CLIENTS,
        userIds: {'test-domain': {'test-user': ['test-client']}},
      });

      expect(payloadBundle.state).toBe(MessageSendingState.CANCELED);
    });
  });
});

describe('createConversation', () => {
  afterEach(() => {
    cleanupProteusServiceMocks();
  });

  describe('calls the api with valid conversation data', () => {
    const createConversationResult = {
      name: 'test',
      receipt_mode: null,
      users: ['user1', 'user2'],
    };
    it('when a new conversation object is given', async () => {
      const proteusService = await prepareProteusService();
      const conversationData = createConversationResult as unknown as NewConversation;
      const returnData = await proteusService.createConversation(conversationData);

      expect(returnData.conversation).toStrictEqual(createConversationResult);
    });

    it('create a new conversation with no name', async () => {
      const proteusService = await prepareProteusService();
      const conversationData = {users: ['user1', 'user2'], receipt_mode: null};
      const returnData = await proteusService.createConversation(conversationData);

      expect(returnData.conversation).toStrictEqual(conversationData);
    });
  });
});
