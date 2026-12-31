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

import React, {FC, Fragment, ReactElement, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isNullOrUndefined, isNumber, isUndefined} from '@sindresorhus/is';
import cx from 'classnames';

import {JumpToLastMessageButton} from './jumpToLastMessageButton';
import {MarkerComponent} from './message/marker/marker';
import {Message, type MessageActions} from './message/message';
import {ScrollToElement} from './message/types';
import {UploadAssets} from './uploadAssets/uploadAssets';
import {filterMessages} from './utils/messagesFilter';
import {groupMessagesBySenderAndTime, isMarker} from './utils/messagesGroup';
import {updateScroll, FocusedElement} from './utils/scrollUpdater';
import {findFirstOutgoingMessage} from './utils/sendingState';
import {useConversationReadBoundary} from './utils/useConversationReadBoundary';

import {useRoveFocus} from '../../hooks/useRoveFocus';
import {AssetRepository} from '../../repositories/assets/assetRepository';
import {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import {MessageRepository} from '../../repositories/conversation/messageRepository';
import {Conversation} from '../../repositories/entity/conversation';
import {ContentMessage} from '../../repositories/entity/message/contentMessage';
import {DecryptErrorMessage} from '../../repositories/entity/message/decryptErrorMessage';
import {MemberMessage} from '../../repositories/entity/message/memberMessage';
import {Message as MessageEntity} from '../../repositories/entity/message/message';
import {User} from '../../repositories/entity/user/user';
import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import type {UserRepository} from '../../repositories/user/userRepository';
import {TabIndex} from '../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {isLastReceivedMessage} from '../../util/conversationMessages';
import {onHitTopOrBottom} from '../../util/dom/onHitTopOrBottom';
import {useResizeObserver} from '../../util/dom/resizeObserver';
import {FadingScrollbar} from '../fadingScrollbar/fadingScrollbar';

const messageScrollDelayInMilliseconds = 10;
const messageFocusDelayInMilliseconds = 1000;
const messageHighlightDurationInMilliseconds = 5000;

interface MessagesListParams {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  assetRepository: AssetRepository;
  cancelConnectionRequest: (message: MemberMessage) => void;
  conversation: Conversation;
  conversationRepository: ConversationRepository;
  cancelPendingReadReceiptsForConversation: (conversation: Conversation) => void;
  getVisibleCallback: (conversationEntity: Conversation, messageEntity: MessageEntity) => (() => void) | undefined;
  invitePeople: (convesation: Conversation) => void;
  messageActions: {
    deleteMessage: (conversation: Conversation, message: MessageEntity) => void;
    deleteMessageEveryone: (conversation: Conversation, message: MessageEntity) => void;
  };
  messageRepository: MessageRepository;
  loadUsersByIdsFromDb: UserRepository['getUsersByIdsFromDb'];
  onClickMessage: MessageActions['onClickMessage'];
  onLoading: (isLoading: boolean) => void;
  resetSession: (messageError: DecryptErrorMessage) => void;
  selfUser: User;
  showImageDetails: (message: ContentMessage, event: React.UIEvent) => void;
  showMessageDetails: (message: MessageEntity, showReactions?: boolean) => void;
  showMessageReactions: (message: MessageEntity, showReactions?: boolean) => void;
  showParticipants: (users: User[]) => void;
  showUserDetails: (user: User | ServiceEntity) => void;
  isMsgElementsFocusable: boolean;
  setMsgElementsFocusable: (isMsgElementsFocusable: boolean) => void;
  isRightSidebarOpen?: boolean;
  updateConversationLastRead: (conversation: Conversation) => void;
  /** Passed in: reading the app context here would add a cycle through rootProvider to conversation */
  isOutboxEnabled: boolean;
  /** Shown above the first message that waits to be sent, or at the end of the list; `null` while there is none */
  offlineNotice: ReactElement | null;
}

export const MessagesList: FC<MessagesListParams> = ({
  fireAndForgetInvoker,
  assetRepository,
  conversation,
  cancelPendingReadReceiptsForConversation,
  selfUser,
  conversationRepository,
  messageRepository,
  loadUsersByIdsFromDb,
  getVisibleCallback,
  onClickMessage,
  showUserDetails,
  showMessageDetails,
  showMessageReactions,
  showImageDetails,
  showParticipants,
  cancelConnectionRequest,
  resetSession,
  invitePeople,
  messageActions,
  onLoading,
  isMsgElementsFocusable,
  setMsgElementsFocusable,
  isRightSidebarOpen = false,
  updateConversationLastRead,
  isOutboxEnabled,
  offlineNotice,
}) => {
  const {
    messages: allMessages,
    lastDeliveredMessage,
    isGuestRoom,
    isGuestAndServicesRoom,
    isActiveParticipant,
    inTeam,
    isLoadingMessages,
    hasAdditionalMessages,
  } = useKoSubscribableChildren(conversation, [
    'inTeam',
    'isActiveParticipant',
    'messages',
    'lastDeliveredMessage',
    'isGuestRoom',
    'isGuestAndServicesRoom',
    'isLoadingMessages',
    'hasAdditionalMessages',
  ]);

  const messageListRef = useRef<HTMLDivElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [highlightedMessage, setHighlightedMessage] = useState<string | undefined>(conversation.initialMessage()?.id);
  const {
    timestamp: conversationLastReadTimestamp,
    setTimestamp: setConversationLastReadTimestamp,
    hasManualUnreadMarker,
  } = useConversationReadBoundary(conversation);

  const filteredMessages = filterMessages(allMessages);
  const filteredMessagesLength = filteredMessages.length;

  const firstOutgoingMessage = offlineNotice === null ? undefined : findFirstOutgoingMessage(filteredMessages);

  const groupedMessages = groupMessagesBySenderAndTime({
    messages: filteredMessages,
    lastReadTimestamp: conversationLastReadTimestamp,
    includeInitialUnreadSeparator: hasManualUnreadMarker,
    splitBySendingState: isOutboxEnabled && offlineNotice !== null,
  });

  const [messagesContainer, setMessagesContainer] = useState<HTMLDivElement | null>(null);

  const shouldShowInvitePeople =
    !conversation.isMeeting() && isActiveParticipant && inTeam && (isGuestRoom || isGuestAndServicesRoom);

  const loadConversation = async (conversation: Conversation, message?: MessageEntity): Promise<MessageEntity[]> => {
    await conversationRepository.updateParticipatingUserEntities(conversation, false, true);

    return !isNullOrUndefined(message)
      ? conversationRepository.getMessagesWithOffset(conversation, message)
      : conversationRepository.getPrecedingMessages(conversation);
  };

  const verticallyCenterMessage = (): boolean => {
    if (filteredMessagesLength === 1) {
      const [firstMessage] = filteredMessages;
      return firstMessage.isMember() && firstMessage.isConnection();
    }
    return false;
  };

  const scrollHeight = useRef(0);
  const nbMessages = useRef(0);
  const focusedElement = useRef<FocusedElement | null>(null);

  const syncScrollPosition = useCallback(() => {
    const scrollingContainer = messagesContainer?.parentElement;
    if (isNullOrUndefined(scrollingContainer) || !loaded) {
      return;
    }

    const newScrollHeight = updateScroll(scrollingContainer, {
      focusedElement: focusedElement.current,
      prevScrollHeight: scrollHeight.current,
      prevNbMessages: nbMessages.current,
      messages: filteredMessages,
      selfUserId: selfUser?.id,
    });

    nbMessages.current = filteredMessages.length;
    scrollHeight.current = newScrollHeight;
  }, [messagesContainer?.parentElement, loaded, filteredMessages, selfUser?.id]);

  // Listen to resizes of the content element (if it's resized it means something has changed in the message list, link a link preview was generated)
  useResizeObserver(syncScrollPosition, messagesContainer);
  // Also listen to the scrolling container resizes (when the window resizes or the inputBar changes)
  useResizeObserver(syncScrollPosition, messagesContainer?.parentElement);

  useLayoutEffect(syncScrollPosition, [syncScrollPosition]);

  const loadPrecedingMessages = async (): Promise<void> => {
    const shouldPullMessages = !isLoadingMessages && hasAdditionalMessages;

    if (shouldPullMessages) {
      await conversationRepository.getPrecedingMessages(conversation);
    }
  };

  const loadFollowingMessages = (): void => {
    const lastMessage = conversation.getNewestMessage();

    if (!isNullOrUndefined(lastMessage)) {
      if (!isLastReceivedMessage(lastMessage, conversation)) {
        // if the last loaded message is not the last of the conversation, we load the subsequent messages
        fireAndForgetInvoker.fireAndForget(async () => {
          await conversationRepository.getSubsequentMessages(conversation, lastMessage);
        });
      }
    }
  };

  useEffect(() => {
    onLoading(true);
    setLoaded(false);
    fireAndForgetInvoker.fireAndForget(async () => {
      await loadConversation(conversation, conversation.initialMessage()).then(() => {
        setTimeout(() => {
          setLoaded(true);
          onLoading(false);
          // if new conversation is loaded but there are unread messages, previous conversation
          // last message visibility might not be cleaned as this conversation last message is not loaded yet
          if (!conversation.hasLastReceivedMessageLoaded()) {
            conversation.isLastMessageVisible(false);
          }
        }, messageScrollDelayInMilliseconds);
      });
    });

    return () => {
      return conversation.release();
    };
  }, [conversation, fireAndForgetInvoker]);

  useLayoutEffect(() => {
    if (loaded && !isNullOrUndefined(messageListRef.current)) {
      onHitTopOrBottom(messageListRef.current, loadPrecedingMessages, loadFollowingMessages);
    }
  }, [loaded]);

  const {focusedId, handleKeyDown, setFocusedId} = useRoveFocus(
    filteredMessages.map(message => {
      return message.id;
    }),
  );

  // when a new conversation is opened using keyboard(enter), focus on the last message
  useEffect(() => {
    if (loaded && history.state?.eventKey === 'Enter') {
      const lastMessage = filteredMessages[filteredMessages.length - 1];
      setFocusedId(lastMessage?.id);

      // reset the eventKey to stop focusing on every new message user send/receive afterwards
      // last message should be focused only when user enters a new conversation using keyboard(press enter)
      history.state.eventKey = '';
      window.history.replaceState(history.state, '', window.location.hash);
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  const scrollToElement: ScrollToElement = ({element, center}, isUnread) => {
    if (isUnread === true && messagesContainer !== null) {
      // if it's a new unread message, but we are not on the first render of the list,
      // we do not need to scroll to the unread message
      return;
    }
    focusedElement.current = {center, element};
    setTimeout(() => {
      return (focusedElement.current = null);
    }, messageFocusDelayInMilliseconds);
    syncScrollPosition();
  };

  const jumpToLastMessage = (): void => {
    if (conversation !== undefined) {
      // jumping to the latest message is an explicit "read" action, resume auto-read
      if (isNumber(conversation.manualUnreadTimestamp())) {
        conversation.clearManualUnreadMarker();
        const newestMessage = conversation.getNewestMessage();
        if (!isUndefined(newestMessage)) {
          setConversationLastReadTimestamp(newestMessage.timestamp());
        }
      }
      // clean up anything like search result
      setHighlightedMessage(undefined);
      conversation.initialMessage(undefined);
      focusedElement.current = null;
      // if there are unloaded messages, the conversation should be marked as read and reloaded
      if (!conversation.hasLastReceivedMessageLoaded()) {
        updateConversationLastRead(conversation);
        conversation.release();
        fireAndForgetInvoker.fireAndForget(async () => {
          await loadConversation(conversation);
        });
      } else {
        // we just need to scroll down
        messageListRef.current?.scrollTo?.({behavior: 'smooth', top: messageListRef.current.scrollHeight});
      }
    }
  };

  return (
    <>
      <FadingScrollbar
        data-uie-uid={conversation.epoch}
        ref={messageListRef}
        id="message-list"
        className={cx('message-list', {'is-right-panel-open': isRightSidebarOpen})}
        tabIndex={TabIndex.UNFOCUSABLE}
      >
        <div ref={setMessagesContainer} className={cx('messages', {'flex-center': verticallyCenterMessage()})}>
          {groupedMessages.flatMap((group, groupIndex) => {
            if (isMarker(group)) {
              return (
                <MarkerComponent key={`${group.type}-${group.timestamp}`} scrollTo={scrollToElement} marker={group} />
              );
            }
            const {messages, firstMessageTimestamp} = group;

            return messages.map((message, messageIndex) => {
              const isLastDeliveredMessage = lastDeliveredMessage?.id === message.id;
              const isLastLoadedMessage =
                groupIndex === groupedMessages.length - 1 && messageIndex === messages.length - 1;

              const isLastMessage = isLastLoadedMessage && conversation.hasLastReceivedMessageLoaded();

              const visibleCallback = (): void => {
                getVisibleCallback(conversation, message)?.();
                if (isLastMessage) {
                  conversation.isLastMessageVisible(true);
                }
              };

              const lastMessageInvisibleCallback = isLastMessage
                ? () => {
                    conversation.isLastMessageVisible(false);
                  }
                : undefined;

              const key = `${isNonEmptyString(message.id) ? message.id : 'message'}-${message.timestamp()}`;

              const isHighlighted =
                highlightedMessage !== undefined && highlightedMessage !== '' && highlightedMessage === message.id;
              const isFocused = focusedId !== undefined && focusedId !== '' && focusedId === message.id;

              return (
                <Fragment key={key}>
                  {message === firstOutgoingMessage && offlineNotice}
                  <Message
                    onVisible={visibleCallback}
                    onVisibilityLost={lastMessageInvisibleCallback}
                    message={message}
                    hideHeader={message.timestamp() !== firstMessageTimestamp}
                    messageActions={messageActions}
                    conversation={conversation}
                    cancelPendingReadReceiptsForConversation={cancelPendingReadReceiptsForConversation}
                    hasReadReceiptsTurnedOn={conversationRepository.expectReadReceipt(conversation)}
                    isLastDeliveredMessage={isLastDeliveredMessage}
                    isHighlighted={isHighlighted}
                    scrollTo={scrollToElement}
                    isSelfTemporaryGuest={selfUser.isTemporaryGuest()}
                    messageRepository={messageRepository}
                    loadUsersByIdsFromDb={loadUsersByIdsFromDb}
                    onClickAvatar={showUserDetails}
                    onClickCancelRequest={cancelConnectionRequest}
                    onClickImage={showImageDetails}
                    onClickInvitePeople={() => {
                      return invitePeople(conversation);
                    }}
                    onClickReactionDetails={message => {
                      return showMessageReactions(message, true);
                    }}
                    onClickMessage={onClickMessage}
                    onClickParticipants={showParticipants}
                    onClickDetails={message => {
                      return showMessageDetails(message);
                    }}
                    onClickResetSession={resetSession}
                    onClickTimestamp={async function (messageId: string) {
                      setHighlightedMessage(messageId);
                      setTimeout(() => {
                        return setHighlightedMessage(undefined);
                      }, messageHighlightDurationInMilliseconds);
                      const messageIsLoaded = conversation.getMessage(messageId);

                      if (isNullOrUndefined(messageIsLoaded)) {
                        setLoaded(false); // this will block automatic scroll triggers (like loading extra messages)
                        const messageEntity = await messageRepository.getMessageInConversationById(
                          conversation,
                          messageId,
                        );
                        conversation.removeMessages();
                        fireAndForgetInvoker.fireAndForget(async () => {
                          await conversationRepository.getMessagesWithOffset(conversation, messageEntity);
                        });
                        setLoaded(true); // unblock automatic scroll triggers
                      }
                    }}
                    selfId={selfUser.qualifiedId}
                    shouldShowInvitePeople={shouldShowInvitePeople}
                    isFocused={isFocused}
                    handleFocus={setFocusedId}
                    handleArrowKeyDown={handleKeyDown}
                    isMsgElementsFocusable={isMsgElementsFocusable}
                    setMsgElementsFocusable={setMsgElementsFocusable}
                  />
                </Fragment>
              );
            });
          })}

          {firstOutgoingMessage === undefined && offlineNotice}

          <UploadAssets assetRepository={assetRepository} conversationId={conversation.id} />
        </div>
        <JumpToLastMessageButton onGoToLastMessage={jumpToLastMessage} conversation={conversation} />
      </FadingScrollbar>
    </>
  );
};
