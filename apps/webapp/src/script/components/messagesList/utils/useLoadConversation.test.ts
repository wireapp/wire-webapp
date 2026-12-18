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

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactActTestSetup';
import '../../../../../test/vitest/reactCleanupTestSetup';

import {act, renderHook} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {Message} from '../../../repositories/entity/message/message';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../util/test/translateForTest';

import {useLoadConversation} from './useLoadConversation';

describe('useLoadConversation', () => {
  it.each([
    {hasInitialMessage: false, manualUnreadTimestamp: undefined},
    {hasInitialMessage: true, manualUnreadTimestamp: undefined},
    {hasInitialMessage: false, manualUnreadTimestamp: 100},
    {hasInitialMessage: true, manualUnreadTimestamp: 100},
  ])(
    'loads members before history with initial message $hasInitialMessage and manual marker $manualUnreadTimestamp',
    async options => {
      const {hasInitialMessage, manualUnreadTimestamp} = options;
      const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
      const initialMessage = new Message('anchor', undefined, translateForTest);
      conversation.initialMessage(hasInitialMessage ? initialMessage : undefined);
      conversation.last_read_timestamp(0);
      conversation.manualUnreadTimestamp(manualUnreadTimestamp);
      const memberUpdate = Promise.withResolvers<Conversation>();
      const updateParticipatingUserEntities = vi.fn().mockReturnValue(memberUpdate.promise);
      const getMessagesWithOffset = vi.fn().mockResolvedValue([initialMessage]);
      const getPrecedingMessages = vi.fn().mockResolvedValue([]);
      const conversationRepository = {
        updateParticipatingUserEntities,
        getMessagesWithOffset,
        getPrecedingMessages,
      } as unknown as ConversationRepository;
      const conversationLastReadTimestamp = {current: 99};
      const onLoading = vi.fn();
      const {result} = renderHook(
        () => {
          return useLoadConversation({conversation, conversationRepository, conversationLastReadTimestamp, onLoading});
        },
        {
          wrapper: createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest})),
        },
      );

      const loading = result.current.loadConversation(conversation);

      expect(conversationLastReadTimestamp.current).toBe(manualUnreadTimestamp === undefined ? 0 : 99);
      expect(conversation.last_read_timestamp()).toBe(0);
      expect(onLoading).toHaveBeenLastCalledWith(true);
      expect(getMessagesWithOffset).not.toHaveBeenCalled();
      expect(getPrecedingMessages).not.toHaveBeenCalled();

      await act(async () => {
        memberUpdate.resolve(conversation);
        const actualMessages = await loading;

        expect(actualMessages).toEqual(hasInitialMessage ? [initialMessage] : []);
      });

      expect(updateParticipatingUserEntities).toHaveBeenCalledWith(conversation, false, true);
      expect(getMessagesWithOffset).toHaveBeenCalledTimes(hasInitialMessage ? 1 : 0);
      expect(getPrecedingMessages).toHaveBeenCalledTimes(hasInitialMessage ? 0 : 1);
      expect(onLoading).toHaveBeenLastCalledWith(false);
    },
  );
});
