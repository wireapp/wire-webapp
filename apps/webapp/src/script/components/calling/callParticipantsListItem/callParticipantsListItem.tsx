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

import React, {type FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';

import {CallParticipantItemContent} from './callParticipantItemContent/callParticipantItemContent';
import {
  callParticipantListItemWrapper,
  callParticipantListItem,
  callParticipantAvatar,
  callParticipantConnecting,
} from './callParticipantsListItem.styles';
import {CallParticipantsListItemHandRaiseIcon} from './callParticipantsListItemHandRaiseIcon';
import {CallParticipantStatusIcons} from './callParticipantStatusIcons';

import {useApplicationContext} from '../../../page/rootProvider';
import {Participant} from '../../../repositories/calling/participant';
import {ChevronDownIcon} from '../../../uiKit/dataDisplay/icon/chevronDownIcon';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {handleKeyDown, KEY} from '../../../util/keyboardUtil';
import {setContextMenuPosition} from '../../../util/util';
import {Avatar, AVATAR_SIZE} from '../../avatar/avatar';
import {UserStatusBadges} from '../../badge/components/userStatusBadges/userStatusBadges';

interface CallParticipantsListItemProps {
  callParticipant: Participant;
  showContextMenu: boolean;
  onContextMenu: (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  isSelfVerified?: boolean;
  isLast?: boolean;
  handRaisedAt?: number | null;
  onToggle?: () => void;
  expanded?: boolean;
  controlsId?: string;
  subtitle?: string;
  nameAccessory?: React.ReactNode;
}

export const CallParticipantsListItem: FunctionComponent<CallParticipantsListItemProps> = ({
  callParticipant,
  isSelfVerified = false,
  showContextMenu,
  onContextMenu,
  isLast = false,
  handRaisedAt = null,
  onToggle,
  expanded,
  controlsId,
  subtitle,
  nameAccessory,
}: CallParticipantsListItemProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {user} = callParticipant;
  const {isMe: isSelf, isFederated} = user;
  const {isAudioEstablished} = useKoSubscribableChildren(callParticipant, ['isAudioEstablished']);

  const {
    isDirectGuest,
    is_verified: isVerified,
    name: userName,
    isExternal,
  } = useKoSubscribableChildren(user, ['isDirectGuest', 'is_verified', 'name', 'isExternal']);

  const handleContextKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    handleKeyDown({
      event,
      callback: () => {
        const newEvent = setContextMenuPosition(event);
        onContextMenu?.(newEvent as unknown as React.MouseEvent<HTMLDivElement>);
      },
      keys: [KEY.ENTER, KEY.SPACE],
    });
  };

  const reactiveProps =
    isAudioEstablished && showContextMenu
      ? {
          role: 'button',
          tabIndex: TabIndex.FOCUSABLE,
          onContextMenu,
          onClick: onContextMenu,
          onKeyDown: handleContextKeyDown,
        }
      : undefined;

  return (
    <div
      {...(!isUndefined(onToggle)
        ? {
            role: 'button',
            tabIndex: TabIndex.FOCUSABLE,
            onClick: onToggle,
            'aria-expanded': expanded,
            'aria-controls': controlsId,
            onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggle();
              }
            },
          }
        : reactiveProps)}
      data-uie-name="item-user"
      data-uie-value={userName}
      css={callParticipantListItemWrapper(isLast)}
    >
      <div css={callParticipantListItem(true)}>
        <Avatar
          avatarSize={AVATAR_SIZE.SMALL}
          participant={user}
          fireAndForgetInvoker={fireAndForgetInvoker}
          aria-hidden="true"
          css={callParticipantAvatar(isAudioEstablished)}
        />

        <CallParticipantItemContent
          isAudioEstablished={isAudioEstablished}
          subtitle={subtitle}
          nameAccessory={nameAccessory}
          user={user}
          isSelf={isSelf}
          showContextMenu={showContextMenu}
          onDropdownClick={event => {
            return onContextMenu?.(event as unknown as React.MouseEvent<HTMLDivElement>);
          }}
        />

        {handRaisedAt !== undefined && handRaisedAt !== null && (
          <CallParticipantsListItemHandRaiseIcon handRaisedAt={handRaisedAt} />
        )}

        {isUndefined(onToggle) &&
          (isAudioEstablished ? (
            <>
              <UserStatusBadges
                config={{
                  guest: isDirectGuest && !isFederated,
                  federated: isFederated,
                  external: isExternal,
                  verified: isSelfVerified && isVerified,
                }}
              />
              <CallParticipantStatusIcons callParticipant={callParticipant} />
            </>
          ) : (
            <span css={callParticipantConnecting}>{translate('videoCallParticipantConnecting')}</span>
          ))}
        {!isUndefined(onToggle) && (
          <ChevronDownIcon
            width={12}
            height={12}
            color="currentColor"
            aria-hidden="true"
            css={{flexShrink: 0, marginLeft: 8, transform: expanded === true ? 'rotate(180deg)' : undefined}}
          />
        )}
      </div>
    </div>
  );
};
