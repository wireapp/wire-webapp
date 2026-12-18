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

import '../../../../util/test/mock/wireEnvMock';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {describe, expect, it, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {act, render, screen} from '@testing-library/react';

import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {User} from '../../../../repositories/entity/user/user';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {StatusIcon} from './statusIcon';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

describe('StatusIcon', () => {
  it('renders a manual unread indicator without creating an unread message count', () => {
    const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);

    render(<StatusIcon conversation={conversation} />, {wrapper: rootProviderWrapper});

    act(() => {
      conversation.manualUnreadTimestamp(1);
    });

    expect(screen.getByTitle('accessibility.conversationStatusUnread')).toBeDefined();
    expect(screen.getByTitle('accessibility.conversationStatusUnread')).toHaveAttribute(
      'data-uie-name',
      'status-manual-unread',
    );
    expect(screen.queryByText('1')).toBeNull();
  });

  it('renders an unread mention icon after the conversation unread state changes', () => {
    const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
    const selfUser = new User(createUuid(), '', translateForTest);
    selfUser.isMe = true;
    conversation.selfUser(selfUser);

    const sender = new User(createUuid(), '', translateForTest);
    const mentionMessage = new ContentMessage(createUuid(), translateForTest);
    mentionMessage.user(sender);
    mentionMessage.timestamp(1);
    vi.spyOn(mentionMessage, 'isUserMentioned').mockReturnValue(true);

    render(<StatusIcon conversation={conversation} />, {wrapper: rootProviderWrapper});

    expect(screen.queryByTitle('accessibility.conversationStatusUnreadMention')).toBeNull();

    act(() => {
      conversation.messages_unordered.push(mentionMessage);
    });

    expect(screen.getByTitle('accessibility.conversationStatusUnreadMention')).toBeDefined();
  });
});
