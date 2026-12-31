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

import type {FunctionComponent} from 'react';

import {unreadCountStyles} from './meetingChatButton.styles';

import {useApplicationContext, useMainViewModel} from '../../../page/rootProvider';
import type {Conversation} from '../../../repositories/entity/conversation';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import * as Icon from '../../icon';

const maximumDisplayedUnreadCount = 99;

interface MeetingChatButtonProps {
  readonly conversation: Conversation;
  readonly className: string;
  readonly onOpen?: () => void;
}

export const MeetingChatButton: FunctionComponent<MeetingChatButtonProps> = ({
  conversation,
  className,
  onOpen,
}: MeetingChatButtonProps) => {
  const {translate, fireAndForgetInvoker} = useApplicationContext();
  const mainViewModel = useMainViewModel();
  const {unreadState} = useKoSubscribableChildren(conversation, ['unreadState']);
  const unreadCount = unreadState.allMessages.length - unreadState.calls.length;
  const hasUnreadMessages = unreadCount > 0;
  const displayedCount =
    unreadCount > maximumDisplayedUnreadCount ? `${maximumDisplayedUnreadCount}+` : String(unreadCount);
  const label = hasUnreadMessages
    ? translate('meetings.chat.openWithUnread', {count: displayedCount})
    : translate('meetings.action.openChat');

  const openChat = (): void => {
    onOpen?.();
    window.focus();
    fireAndForgetInvoker.fireAndForget(() => {
      return mainViewModel.content.showMeetingConversation(conversation);
    });
  };

  return (
    <button
      type="button"
      className={className}
      onClick={openChat}
      onKeyDown={event => {
        return handleKeyDown({event, callback: openChat, keys: [KEY.ENTER, KEY.SPACE]});
      }}
      title={label}
      aria-label={label}
      data-uie-name="do-open-meeting-chat"
      data-uie-value={unreadCount}
    >
      {hasUnreadMessages ? (
        <span css={unreadCountStyles} aria-hidden="true" data-uie-name="status-meeting-chat-unread">
          {displayedCount}
        </span>
      ) : (
        <Icon.MessageIcon width={16} height={16} />
      )}
    </button>
  );
};
