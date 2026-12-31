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

import '../../../../../test/vitest/reactTestSetup';
import '../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {CONVERSATION_PROTOCOL} from '../../../apiClient/team/feature/featureList.types';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {Conversation} from '../../../repositories/entity/conversation';
import {CALL_MESSAGE_TYPE} from '../../../message/callMessageType';
import {CallMessage} from '../../../repositories/entity/message/callMessage';
import {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import {User} from '../../../repositories/entity/user/user';
import {translateForTest} from '../../../util/test/translateForTest';
import {createUuid} from '../../../util/uuid';
import type {MainViewModel} from '../../../viewModel/mainViewModel';

import {MeetingChatButton} from './meetingChatButton';

const createConversation = (unreadMessages: number): Conversation => {
  const conversation = new Conversation(createUuid(), 'example.com', CONVERSATION_PROTOCOL.MLS, translateForTest);
  const sender = new User(createUuid(), 'example.com', translateForTest);
  const messages = Array.from({length: unreadMessages}, (_value, index) => {
    const message = new ContentMessage(createUuid(), translateForTest);
    message.user(sender);
    message.timestamp(index + 1);
    return message;
  });
  conversation.addMessages(messages);
  return conversation;
};

const renderButton = (conversation: Conversation, onOpen?: () => void): Mock => {
  const showMeetingConversation = vi.fn().mockResolvedValue(undefined);
  render(<MeetingChatButton className="button" conversation={conversation} onOpen={onOpen} />, {
    wrapper: createRootProviderWrapperForTest(
      createRootContextValueForTest({
        fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
        mainViewModel: {content: {showMeetingConversation}} as unknown as MainViewModel,
        translate: translateForTest,
      }),
    ),
  });
  return showMeetingConversation;
};

describe('MeetingChatButton', () => {
  it('shows the chat icon when everything is read', () => {
    renderButton(createConversation(0));

    expect(screen.getByRole('button').querySelector('svg')).not.toBeNull();
  });

  it.each([
    [3, '3'],
    [100, '99+'],
  ])('replaces the icon with the unread count for %i messages', (unreadMessages, expectedCount) => {
    renderButton(createConversation(unreadMessages));

    const button = screen.getByRole('button');
    expect(button.textContent).toBe(expectedCount);
    expect(button.querySelector('svg')).toBeNull();
  });

  it('does not count missed calls', () => {
    const conversation = createConversation(2);
    const missedCall = new CallMessage(CALL_MESSAGE_TYPE.DEACTIVATED, undefined, 0, translateForTest);
    vi.spyOn(conversation, 'unreadState').mockReturnValue({
      ...conversation.unreadState(),
      calls: [missedCall],
    });
    renderButton(conversation);

    expect(screen.getByRole('button').textContent).toBe('1');
  });

  it.each(['{Enter}', ' '])('opens the chat once when activated with the key "%s"', async key => {
    vi.spyOn(window, 'focus').mockReturnValue(undefined);
    const showMeetingConversation = renderButton(createConversation(0));

    screen.getByRole('button').focus();
    await userEvent.keyboard(key);

    expect(showMeetingConversation).toHaveBeenCalledTimes(1);
  });

  it('opens the meeting conversation', () => {
    vi.spyOn(window, 'focus').mockReturnValue(undefined);
    const conversation = createConversation(0);
    const onOpen = vi.fn();
    const showMeetingConversation = renderButton(conversation, onOpen);

    fireEvent.click(screen.getByRole('button'));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(showMeetingConversation).toHaveBeenCalledWith(conversation);
  });
});
