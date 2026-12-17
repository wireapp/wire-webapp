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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactTestSetup';

import {act, renderHook} from '@testing-library/react';
import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';

import {Conversation} from '../../../repositories/entity/conversation';
import {Message} from '../../../repositories/entity/message/message';
import {translateForTest} from '../../../util/test/translateForTest';

import {useConversationReadBoundary} from './useConversationReadBoundary';
import {describe, expect, it} from 'vitest';

describe('useConversationReadBoundary', () => {
  it('uses the next conversation boundary when switching without remounting', () => {
    const firstConversation = new Conversation(
      'first-conversation',
      '',
      CONVERSATION_PROTOCOL.PROTEUS,
      translateForTest,
    );
    const secondConversation = new Conversation(
      'second-conversation',
      '',
      CONVERSATION_PROTOCOL.PROTEUS,
      translateForTest,
    );
    firstConversation.last_read_timestamp(100);
    secondConversation.last_read_timestamp(500);
    secondConversation.manualUnreadTimestamp(200);
    const {result, rerender} = renderHook(
      conversation => {
        return useConversationReadBoundary(conversation);
      },
      {initialProps: firstConversation},
    );

    rerender(secondConversation);

    expect(result.current.timestamp).toBe(199);
    expect(result.current.timestampReference.current).toBe(199);
    expect(result.current.hasManualUnreadMarker).toBe(true);
  });
  it('keeps automatic read progress from moving the separator and updates it for an explicit marker', () => {
    const conversation = new Conversation('conversation', '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    conversation.last_read_timestamp(100);
    const {result} = renderHook(() => {
      return useConversationReadBoundary(conversation);
    });

    act(() => {
      conversation.setTimestamp(105, Conversation.TIMESTAMP_TYPE.LAST_READ);
    });

    expect(result.current.timestamp).toBe(100);

    const selectedMessage = new Message('selected-message', undefined, translateForTest);
    selectedMessage.timestamp(105);

    act(() => {
      conversation.markUnreadFrom(selectedMessage);
    });

    expect(result.current.timestamp).toBe(104);
    expect(result.current.timestampReference.current).toBe(104);

    act(() => {
      conversation.clearManualUnreadMarker();
    });

    expect(result.current.timestamp).toBe(105);
  });
});
