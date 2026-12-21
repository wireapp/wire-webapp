/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import React, {
  CSSProperties,
  KeyboardEvent as ReactKeyBoardEvent,
  MouseEvent as ReactMouseEvent,
  useCallback,
  useRef,
  useState,
  type FunctionComponent,
} from 'react';

import {CSSObject} from '@emotion/react';
import {isNullOrUndefined, isNumber, isUndefined} from '@sindresorhus/is';
import cx from 'classnames';
import {noop} from 'noop-esm';

import {CellDescription} from './components/cellDescription/cellDescription';
import {StatusIcon} from './components/statusIcon/statusIcon';

import {CONVERSATION_ACCESS} from '../../apiClient/conversation/conversation';
import {useConversationCall} from '../../hooks/useConversationCall';
import type {RegisterConversationElement} from '../../hooks/useConversationFocus';
import {useNoInternetCallGuard} from '../../hooks/useNoInternetCallGuard/useNoInternetCallGuard';
import {useApplicationContext} from '../../page/rootProvider';
import type {Conversation} from '../../repositories/entity/conversation';
import {MediaType} from '../../repositories/media/mediaType';
import {Tooltip} from '../../uiKit/dataDisplay/tooltip/tooltip';
import {TabIndex} from '../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {isKey, isOneOfKeys, KEY} from '../../util/keyboardUtil';
import {useChannelsFeatureFlag} from '../../util/useChannelsFeatureFlag';
import {setContextMenuPosition} from '../../util/util';
import {Avatar, AVATAR_SIZE} from '../avatar/avatar';
import {ChannelAvatar} from '../avatar/channelAvatar';
import {GroupAvatar} from '../avatar/groupAvatar';
import {UserBlockedBadge} from '../badge/components/userBlockedBadge/userBlockedBadge';
import {UserInfo} from '../userInfo/userInfo';

interface ConversationListCellProps {
  conversation: Conversation;
  dataUieName: string;
  isSelected?: (conversation: Conversation) => boolean;
  onClick: (event: ReactMouseEvent<HTMLDivElement, MouseEvent> | ReactKeyBoardEvent<HTMLDivElement>) => void;
  onJoinCall: (conversation: Conversation, mediaType: MediaType) => Promise<void>;
  rightClick: (conversation: Conversation, event: MouseEvent | React.MouseEvent<Element, MouseEvent>) => void;
  showJoinButton: boolean;
  handleArrowKeyDown: (e: React.KeyboardEvent) => void;
  isFocused?: boolean;
  listItemCss?: CSSObject;
  listItemStyle?: CSSProperties;
  // This method resetting the current focused conversation to first conversation on click outside or click tab or shift + tab
  resetConversationFocus: () => void;
  registerConversationElement?: RegisterConversationElement;
}

export const ConversationListCell: FunctionComponent<ConversationListCellProps> = ({
  showJoinButton,
  conversation,
  onJoinCall,
  onClick = noop,
  isSelected = () => {
    return false;
  },
  rightClick = noop,
  dataUieName,
  handleArrowKeyDown,
  isFocused = false,
  listItemCss,
  listItemStyle,
  resetConversationFocus,
  registerConversationElement,
}: ConversationListCellProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    isGroup,
    is1to1,
    participating_user_ets: users,
    display_name: displayName,
    isSelfUserRemoved,
    unreadState,
    mutedState,
    isRequest,
    isConversationWithBlockedUser,
    isChannel,
    isGroupOrChannel,
    isGhostGroup,
    manualUnreadTimestamp,
  } = useKoSubscribableChildren(conversation, [
    'isGroup',
    'is1to1',
    'participating_user_ets',
    'display_name',
    'isSelfUserRemoved',
    'unreadState',
    'mutedState',
    'isRequest',
    'isConversationWithBlockedUser',
    'isChannel',
    'isGroupOrChannel',
    'isGhostGroup',
    'manualUnreadTimestamp',
  ]);

  const guardCall = useNoInternetCallGuard({
    description: translate('callNotEstablishedDescription'),
    descriptionPoints: [
      translate('callNotEstablishedDescriptionPoint1'),
      translate('callNotEstablishedDescriptionPoint2'),
      translate('callNotEstablishedDescriptionPoint3'),
    ],
    title: translate('callNotEstablishedTitle'),
    translate,
  });
  const {isCallConnecting} = useConversationCall(conversation);

  const {isChannelsEnabled} = useChannelsFeatureFlag();
  const isActive = isSelected(conversation);
  const firstUserEntity = conversation.firstUserEntity();

  const unregisterConversationElement = useRef<(() => void) | null>(null);
  const setConversationElement = useCallback(
    (element: HTMLDivElement | null) => {
      unregisterConversationElement.current?.();
      unregisterConversationElement.current = !isNullOrUndefined(element)
        ? (registerConversationElement?.(conversation.id, element) ?? null)
        : null;
    },
    [conversation.id, registerConversationElement],
  );
  const contextMenuRef = useRef<HTMLButtonElement>(null);
  const [focusContextMenu, setContextMenuFocus] = useState(false);
  const [isContextMenuOpen, setContextMenuOpen] = useState(false);
  const [isConversationNameFocusVisible, setIsConversationNameFocusVisible] = useState(false);
  const contextMenuKeyboardShortcut = `keyboard-shortcut-${conversation.id}`;
  const unreadMessagesCount = unreadState.allMessages.length;
  const isMutedConversation = !conversation.showNotificationsEverything();
  const accessibilityParts = [displayName];

  if (unreadMessagesCount > 0) {
    accessibilityParts.push(`${unreadMessagesCount} ${translate('conversationLabelUnread')}`);
  } else if (isNumber(manualUnreadTimestamp)) {
    accessibilityParts.push(translate('conversationLabelUnread'));
  }

  if (isMutedConversation) {
    accessibilityParts.push(translate('accessibility.conversationMuted'));
  }

  accessibilityParts.push(
    translate(isActive ? 'accessibility.conversationSelected' : 'accessibility.conversationNotSelected'),
  );

  const accessibilityConversationLabel = `${accessibilityParts.join(', ')}. ${translate(
    'accessibility.openConversation',
    {
      name: displayName,
    },
  )}`;

  // Ref for immediate synchronous protection from multiple clicks
  const isJoiningCallRef = useRef(false);

  // Button is disabled if either local state or call state indicates joining
  const isButtonDisabled = isJoiningCallRef.current || isCallConnecting;

  const openContextMenu = (event: MouseEvent | React.MouseEvent<Element, MouseEvent>): void => {
    event.stopPropagation();
    event.preventDefault();
    rightClick(conversation, event);
  };

  const handleJoinCall = async (event: React.MouseEvent): Promise<void> => {
    event.preventDefault();

    // Check ref first for immediate synchronous protection
    if (isJoiningCallRef.current || isButtonDisabled) {
      return;
    }

    // Immediately disable synchronously
    isJoiningCallRef.current = true;

    try {
      await guardCall(async () => {
        await onJoinCall(conversation, MediaType.AUDIO);
        isJoiningCallRef.current = false;
      });
    } catch {
      // Re-enable on error
      isJoiningCallRef.current = false;
    }
  };

  const handleDivKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === KEY.SPACE || event.key === KEY.ENTER) {
      onClick(event);
    } else if (isKey(event, KEY.ARROW_RIGHT)) {
      setContextMenuFocus(true);
      contextMenuRef.current?.focus();
    } else {
      setContextMenuFocus(false);
    }

    handleArrowKeyDown(event);
  };

  const handleContextKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === KEY.SPACE || event.key === KEY.ENTER) {
      const newEvent = setContextMenuPosition(event);
      rightClick(conversation, newEvent);
      setContextMenuOpen(true);
      return;
    }

    if (event.key === KEY.TAB || (event.shiftKey && event.key === KEY.TAB)) {
      resetConversationFocus();
    }

    setContextMenuFocus(false);
    setContextMenuOpen(false);

    // when focused on the context menu and the menu is closed pressing up/down arrow keys will
    // get the focus back to the conversation list items
    if (isOneOfKeys(event, [KEY.ARROW_UP, KEY.ARROW_DOWN]) && !isContextMenuOpen) {
      handleArrowKeyDown(event);
    }
  };

  return (
    <li
      onContextMenu={openContextMenu}
      data-uie-name={dataUieName}
      data-uie-uid={conversation.id}
      data-uie-value={displayName}
      data-uie-status={isActive ? 'active' : 'inactive'}
      data-protocol={conversation.protocol}
      className={cx('conversation-list-cell', {'conversation-list-cell--active': isActive})}
      css={listItemCss}
      style={listItemStyle}
    >
      <div
        role="button"
        ref={setConversationElement}
        className="conversation-list-cell-main-button"
        onClick={event => {
          event.stopPropagation();
          event.preventDefault();
          onClick(event);
        }}
        onKeyDown={handleDivKeyDown}
        onFocus={event => {
          const isFocusVisibleOnConversationRow =
            event.target === event.currentTarget && event.currentTarget.matches(':focus-visible');
          setIsConversationNameFocusVisible(isFocusVisibleOnConversationRow);
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setIsConversationNameFocusVisible(false);
          }
        }}
        data-uie-name="go-open-conversation"
        tabIndex={isFocused ? TabIndex.FOCUSABLE : TabIndex.UNFOCUSABLE}
        aria-label={accessibilityConversationLabel}
        aria-describedby={contextMenuKeyboardShortcut}
        aria-current={isActive}
      >
        <span
          id={contextMenuKeyboardShortcut}
          aria-label={translate('accessibility.conversationOptionsMenuAccessKey')}
        />

        <div
          className={cx('conversation-list-cell-left', {
            'conversation-list-cell-left-opaque': isSelfUserRemoved || users.length === 0,
          })}
        >
          {isChannel &&
            (isChannelsEnabled ? (
              <ChannelAvatar
                conversationID={conversation.id}
                isLocked={conversation.accessModes?.includes(CONVERSATION_ACCESS.LINK) !== true}
                className="conversation-list-cell-avatar-arrow"
              />
            ) : (
              <GroupAvatar conversationID={conversation.id} className="conversation-list-cell-avatar-arrow" />
            ))}

          {isGroup && <GroupAvatar conversationID={conversation.id} className="conversation-list-cell-avatar-arrow" />}

          {!isGroupOrChannel && users.length > 0 && (
            <Avatar participant={users[0]} avatarSize={AVATAR_SIZE.SMALL} fireAndForgetInvoker={fireAndForgetInvoker} />
          )}
        </div>

        <div className="conversation-list-cell-center">
          {is1to1 && !isUndefined(firstUserEntity) ? (
            <UserInfo
              user={firstUserEntity}
              isActive={isActive}
              showTruncatedNameTooltip
              isNameFocusVisible={isConversationNameFocusVisible}
            >
              {isConversationWithBlockedUser && <UserBlockedBadge />}
            </UserInfo>
          ) : (
            <Tooltip
              body={displayName}
              truncatedNameTooltip={{isNameFocusVisible: isConversationNameFocusVisible}}
              style={{width: '100%', minWidth: 0}}
            >
              <span
                className={cx('conversation-list-cell-name', {'conversation-list-cell-name--active': isActive})}
                style={{display: 'block', width: '100%', minWidth: 0}}
              >
                {displayName}
              </span>
            </Tooltip>
          )}

          <CellDescription
            conversation={conversation}
            mutedState={mutedState}
            isActive={isActive}
            isRequest={isRequest}
            unreadState={unreadState}
            isGhostGroup={isGhostGroup}
          />
        </div>
      </div>

      <div className="conversation-list-cell-right">
        <button
          ref={contextMenuRef}
          className={cx('conversation-list-cell-context-menu', {
            'conversation-list-cell-context-menu--active': isActive,
          })}
          data-uie-name="go-options"
          aria-label={translate('accessibility.conversationOptionsMenu')}
          type="button"
          tabIndex={focusContextMenu && isFocused ? TabIndex.FOCUSABLE : TabIndex.UNFOCUSABLE}
          aria-haspopup="true"
          onClick={event => {
            event.stopPropagation();
            rightClick(conversation, event.nativeEvent);
          }}
          onKeyDown={handleContextKeyDown}
        />

        {!showJoinButton && <StatusIcon conversation={conversation} />}

        {showJoinButton && (
          <button
            onClick={handleJoinCall}
            type="button"
            className="call-ui__button call-ui__button--green call-ui__button--join"
            data-uie-name="do-call-controls-call-join"
            disabled={isButtonDisabled}
          >
            {translate('callJoin')}
          </button>
        )}
      </div>
    </li>
  );
};
