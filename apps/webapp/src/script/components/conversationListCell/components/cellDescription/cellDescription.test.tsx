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

import '../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactTestSetup';

import {CONVERSATION_PROTOCOL} from '../../../../apiClient/team/feature/featureList.types';
import {act, render, screen} from '@testing-library/react';
import type {RenderResult} from '@testing-library/react';
import type {ReactElement} from 'react';

import {NOTIFICATION_STATE} from '../../../../repositories/conversation/notificationSetting';
import {Conversation} from '../../../../repositories/entity/conversation';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {Text} from '../../../../repositories/entity/message/text';
import {User} from '../../../../repositories/entity/user/user';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';
import {createUuid} from '../../../../util/uuid';

import {CellDescription} from './cellDescription';
import {describe, expect, it} from 'vitest';

const rootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForTest}),
);

type ConversationWithUnreadTextMessage = {
  conversation: Conversation;
  unreadMessage: ContentMessage;
};

function createConversationWithUnreadTextMessage(): ConversationWithUnreadTextMessage {
  const conversation = new Conversation(createUuid(), '', CONVERSATION_PROTOCOL.PROTEUS, translateForTest);
  const selfUser = new User(createUuid(), '', translateForTest);
  selfUser.isMe = true;
  conversation.selfUser(selfUser);
  conversation.mutedState(NOTIFICATION_STATE.EVERYTHING);

  const sender = new User(createUuid(), '', translateForTest);
  const unreadMessage = new ContentMessage(createUuid(), translateForTest);
  unreadMessage.user(sender);
  unreadMessage.timestamp(1);
  unreadMessage.assets([new Text(createUuid(), 'Unread preview')]);

  conversation.setTimestamp(0, Conversation.TIMESTAMP_TYPE.LAST_READ, true);
  conversation.messages_unordered.push(unreadMessage);

  return {conversation, unreadMessage};
}

function renderCellDescription(conversation: Conversation): RenderResult {
  return render(
    <CellDescription
      conversation={conversation}
      mutedState={conversation.mutedState()}
      isActive={false}
      isRequest={conversation.isRequest()}
      isGhostGroup={false}
      unreadState={conversation.unreadState()}
    />,
    {wrapper: rootProviderWrapper},
  );
}

function createCellDescriptionElement(conversation: Conversation): ReactElement {
  return (
    <CellDescription
      conversation={conversation}
      mutedState={conversation.mutedState()}
      isActive={false}
      isRequest={conversation.isRequest()}
      isGhostGroup={false}
      unreadState={conversation.unreadState()}
    />
  );
}

describe('CellDescription', () => {
  it('removes the unread second-line preview after the conversation becomes read', () => {
    const {conversation, unreadMessage} = createConversationWithUnreadTextMessage();
    const {rerender} = renderCellDescription(conversation);

    expect(screen.getByText(/Unread preview/)).toBeDefined();

    act(() => {
      conversation.setTimestamp(unreadMessage.timestamp(), Conversation.TIMESTAMP_TYPE.LAST_READ);
    });

    rerender(createCellDescriptionElement(conversation));

    expect(screen.queryByText(/Unread preview/)).toBeNull();
  });
});
