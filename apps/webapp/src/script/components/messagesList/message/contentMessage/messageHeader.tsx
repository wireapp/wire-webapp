/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import {type ReactElement} from 'react';

import type {JSX} from '@emotion/react/jsx-runtime';
import {isNonEmptyString} from '@sindresorhus/is';

import {headerIconBadge, headerLabelBadge, headerIconSizeM, headerIconSizeS} from './messageHeader.styles';

import {useApplicationContext} from '../../../../page/rootProvider';
import {ContentMessage} from '../../../../repositories/entity/message/contentMessage';
import {DeleteMessage} from '../../../../repositories/entity/message/deleteMessage';
import {User} from '../../../../repositories/entity/user/user';
import {ServiceEntity} from '../../../../repositories/integration/serviceEntity';
import {Tooltip} from '../../../../uiKit/dataDisplay/tooltip/tooltip';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {AVATAR_SIZE, Avatar} from '../../../avatar/avatar';
import {UserBlockedBadge} from '../../../badge/components/userBlockedBadge/userBlockedBadge';
import * as Icon from '../../../icon';
import {UserName} from '../../../userName/userName';

type MessageHeaderParams = {
  message: ContentMessage | DeleteMessage;
  onClickAvatar: (user: User | ServiceEntity) => void;
  focusTabIndex?: number;
  /** Will not display the guest, federated or service badges next to the user name */
  noBadges?: boolean;
  /** Will not use the user's accent color to display the user name */
  noColor?: boolean;
  uieName?: string;
  children?: React.ReactNode;
};

function BadgeSection({sender}: {sender: User}): JSX.Element {
  const {translate} = useApplicationContext();

  return (
    <>
      {sender.isService && (
        <span className="message-header-icon-service" css={headerIconBadge}>
          <Icon.ServiceIcon css={headerIconSizeS} />
        </span>
      )}

      {sender.isExternal() && (
        <Tooltip
          body={translate('rolePartner')}
          data-uie-name="sender-external"
          className="message-header-icon-external"
          css={headerIconBadge}
        >
          <Icon.ExternalIcon css={headerIconSizeM} />
        </Tooltip>
      )}

      {sender.isFederated && (
        <Tooltip
          className="message-header-icon-guest"
          body={sender.handle}
          data-uie-name="sender-federated"
          css={headerIconBadge}
        >
          <Icon.FederationIcon css={headerIconSizeM} />
        </Tooltip>
      )}

      {sender.isDeleted && (
        <p data-uie-name="sender-deleted" css={headerLabelBadge}>
          {translate('unavailableUser')}
        </p>
      )}

      {sender.isDirectGuest() && !sender.isFederated && (
        <Tooltip
          className="message-header-icon-guest"
          body={translate('conversationGuestIndicator')}
          data-uie-name="sender-guest"
          css={headerIconBadge}
        >
          <Icon.GuestIcon css={headerIconSizeS} />
        </Tooltip>
      )}
    </>
  );
}

export function MessageHeader({
  message,
  onClickAvatar,
  focusTabIndex,
  noBadges = false,
  noColor = false,
  uieName = '',
  children,
}: MessageHeaderParams): ReactElement {
  const {fireAndForgetInvoker} = useApplicationContext();
  const {user: sender} = useKoSubscribableChildren(message, ['user']);
  const {isAvailable, isBlocked} = useKoSubscribableChildren(sender, ['isAvailable', 'isBlocked']);

  return (
    <div className="message-header">
      <div className="message-header-icon">
        <Avatar
          tabIndex={focusTabIndex}
          participant={sender}
          fireAndForgetInvoker={fireAndForgetInvoker}
          onAvatarClick={onClickAvatar}
          avatarSize={AVATAR_SIZE.X_SMALL}
        />
      </div>

      <div className="message-header-label" data-uie-name={uieName}>
        <h4
          className={`message-header-label-sender ${!noColor && message.accent_color()}`}
          css={!isAvailable ? {color: 'var(--text-input-placeholder)'} : {}}
          data-uie-name={isNonEmptyString(uieName) ? `${uieName}-sender-name` : 'sender-name'}
          data-uie-uid={sender.id}
        >
          <UserName user={sender} />
        </h4>

        {isBlocked && (
          <span css={{marginLeft: 4}}>
            <UserBlockedBadge />
          </span>
        )}

        {!noBadges && <BadgeSection sender={sender} />}

        {children}
      </div>
    </div>
  );
}
