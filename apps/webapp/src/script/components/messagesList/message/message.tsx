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

import React, {useLayoutEffect, useRef, useEffect, type FunctionComponent} from 'react';

import {isFunction, isNull} from '@sindresorhus/is';
import cx from 'classnames';

import type {ElementType, MessageDetails} from './contentMessage/asset/textMessageRenderer/textMessageRenderer';
import {MessageWrapper} from './messageWrapper';
import {ScrollToElement} from './types';
import {useMessageFocusedTabIndex} from './util';

import {QualifiedId} from '../../../apiClient/user/qualifiedId';
import type {MessageRepository} from '../../../repositories/conversation/messageRepository';
import type {Conversation} from '../../../repositories/entity/conversation';
import type {ContentMessage} from '../../../repositories/entity/message/contentMessage';
import type {DecryptErrorMessage} from '../../../repositories/entity/message/decryptErrorMessage';
import type {MemberMessage as MemberMessageEntity} from '../../../repositories/entity/message/memberMessage';
import {Message as BaseMessage} from '../../../repositories/entity/message/message';
import type {User} from '../../../repositories/entity/user/user';
import {ServiceEntity} from '../../../repositories/integration/serviceEntity';
import {TeamState} from '../../../repositories/team/teamState';
import type {UserRepository} from '../../../repositories/user/userRepository';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {getAllFocusableElements, setElementsTabIndex} from '../../../util/focusUtil';
import {isTabKey} from '../../../util/keyboardUtil';
import {InViewport} from '../../inViewport/inViewport';

export interface MessageActions {
  onClickAvatar: (user: User | ServiceEntity) => void;
  onClickCancelRequest: (message: MemberMessageEntity) => void;
  onClickImage: (message: ContentMessage, event: React.UIEvent) => void;
  onClickInvitePeople: () => void;
  onClickReactionDetails: (message: BaseMessage) => void;
  onClickMessage: (event: MouseEvent | KeyboardEvent, elementType: ElementType, messageDetails: MessageDetails) => void;
  onClickParticipants: (participants: User[]) => void;
  onClickDetails: (message: BaseMessage) => void;
  onClickResetSession: (messageError: DecryptErrorMessage) => void;
  onClickTimestamp: (messageId: string) => void;
}

export interface MessageParams extends MessageActions {
  conversation: Conversation;
  cancelPendingReadReceiptsForConversation: (conversation: Conversation) => void;
  hasReadReceiptsTurnedOn: boolean;
  isLastDeliveredMessage: boolean;
  isSelfTemporaryGuest: boolean;
  message: BaseMessage;
  /** whether the message should display the user avatar and user name before the actual content */
  hideHeader: boolean;
  messageActions: {
    deleteMessage: (conversation: Conversation, message: BaseMessage) => void;
    deleteMessageEveryone: (conversation: Conversation, message: BaseMessage) => void;
  };
  messageRepository: MessageRepository;
  loadUsersByIdsFromDb: UserRepository['getUsersByIdsFromDb'];
  onVisible?: () => void;
  onVisibilityLost?: () => void;
  selfId: QualifiedId;
  shouldShowInvitePeople: boolean;
  teamState?: TeamState;
  /** whether the message is being accessed using the keyboard (will then show the focus state of the elements) */
  isFocused: boolean;
  /** will visually highlight the message when it's being loaded */
  isHighlighted: boolean;
  handleFocus: (id: string) => void;
  handleArrowKeyDown: (e: React.KeyboardEvent) => void;
  isMsgElementsFocusable: boolean;
  setMsgElementsFocusable: (isMsgElementsFocusable: boolean) => void;
}

export const Message: FunctionComponent<MessageParams & {scrollTo?: ScrollToElement}> = (
  props: MessageParams & {scrollTo?: ScrollToElement},
) => {
  const {
    message,
    isHighlighted,
    hideHeader,
    onVisible,
    onVisibilityLost,
    scrollTo,
    isFocused,
    handleFocus,
    handleArrowKeyDown,
    isMsgElementsFocusable,
    setMsgElementsFocusable,
  } = props;
  const messageElementRef = useRef<HTMLDivElement>(null);
  const {status, ephemeral_expires} = useKoSubscribableChildren(message, ['status', 'ephemeral_expires']);
  const messageFocusedTabIndex = useMessageFocusedTabIndex(isFocused);

  useLayoutEffect(() => {
    if (isNull(messageElementRef.current)) {
      return;
    }
    if (isHighlighted) {
      scrollTo?.({center: true, element: messageElementRef.current});
      // for reply message, focus on the original message when original message link is clicked for keyboard users
      handleFocus(message.id);
    }
  }, [isHighlighted]);

  const handleDivKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    // when a message is focused set its elements focusable
    if (!event.shiftKey && isTabKey(event)) {
      if (isNull(messageElementRef.current)) {
        return;
      }
      setMsgElementsFocusable(true);
    }
    if (isTabKey(event)) {
      // don't call arrow key down for tab key
      // on tab key from message element reset the floating action menu selection
      return;
    }
    handleArrowKeyDown(event);
  };

  useEffect(() => {
    // Move element into view when it is focused
    if (isFocused) {
      messageElementRef.current?.focus();
    }
  }, [isFocused]);

  // When component is unmounted, it's not visible anymore
  useEffect(() => {
    return onVisibilityLost;
  }, [onVisibilityLost]);

  // set message elements focus for non content type mesages
  // some non content type message has interactive element like invite people for member message
  useEffect(() => {
    if (isNull(messageElementRef.current) || message.isContent()) {
      return;
    }
    const interactiveMsgElements = getAllFocusableElements(messageElementRef.current);
    setElementsTabIndex(interactiveMsgElements, isMsgElementsFocusable && isFocused);
  }, [isFocused, isMsgElementsFocusable, message]);

  const messageContent = (
    <MessageWrapper
      {...props}
      hideHeader={hideHeader}
      isFocused={isFocused}
      isMsgElementsFocusable={isMsgElementsFocusable}
    />
  );

  return (
    /*eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions*/
    <div
      className={cx('message message-wrapper', {
        'message-marked': isHighlighted,
        'content-message': message.isContent(),
        'system-message': !message.isContent(),
      })}
      ref={messageElementRef}
      data-uie-uid={message.id}
      data-uie-value={message.super_type}
      data-uie-expired-status={ephemeral_expires}
      data-uie-send-status={status}
      data-uie-name="item-message"
      role="list"
      tabIndex={messageFocusedTabIndex}
      onKeyDown={handleDivKeyDown}
      onClick={() => {
        return handleFocus(message.id);
      }}
    >
      {isFunction(onVisible) ? (
        <InViewport
          requireFullyInView
          allowBiggerThanViewport
          checkOverlay
          onVisible={onVisible}
          onVisibilityLost={onVisibilityLost}
        >
          {messageContent}
        </InViewport>
      ) : (
        messageContent
      )}
    </div>
  );
};
