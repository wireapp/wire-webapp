/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {memo, type FunctionComponent} from 'react';

import cx from 'classnames';

import * as styles from './userDetails.styles';

import {Avatar, AVATAR_SIZE} from '../../../components/avatar/avatar';
import {UserVerificationBadges} from '../../../components/badge/components/verificationBadges/verificationBadges';
import {LegalHoldDot} from '../../../components/legalHoldDot/legalHoldDot';
import {User} from '../../../repositories/entity/user/user';
import {AvailabilityContextMenu} from '../../../ui/availabilityContextMenu';
import {TabIndex} from '../../../uiKit/utils/enums';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {useApplicationContext} from '../../rootProvider';

interface AvailabilityStateButtonWrapperProps {
  children: React.ReactElement;
  isTeam: boolean;
  showAvailabilityContextMenu: (event: MouseEvent) => void;
}

const AvailabilityStateButtonWrapper: FunctionComponent<AvailabilityStateButtonWrapperProps> = ({
  children,
  isTeam = false,
  showAvailabilityContextMenu,
}: AvailabilityStateButtonWrapperProps) => {
  return isTeam ? (
    <button
      onClick={event => {
        return showAvailabilityContextMenu(event.nativeEvent);
      }}
      className="button-reset-default user-details-avatar"
    >
      {children}
    </button>
  ) : (
    children
  );
};

interface UserDetailsProps {
  user: User;
  groupId?: string;
  isTeam?: boolean;
  isSideBarOpen?: boolean;
}

const UserDetailsComponent: FunctionComponent<UserDetailsProps> = ({
  user,
  isTeam = false,
  groupId,
  isSideBarOpen = false,
}: UserDetailsProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    name: userName,
    username: userHandle,
    isOnLegalHold,
    hasPendingLegalHold,
  } = useKoSubscribableChildren(user, ['hasPendingLegalHold', 'isOnLegalHold', 'name', 'username']);

  const showLegalHold = isOnLegalHold || hasPendingLegalHold;

  const showAvailabilityContextMenu = (event: MouseEvent): void => {
    AvailabilityContextMenu.show(event, 'left-list-availability-menu', {
      none: translate('userAvailabilityNone'),
      available: translate('userAvailabilityAvailable'),
      busy: translate('userAvailabilityBusy'),
      away: translate('userAvailabilityAway'),
    });
  };

  return (
    <div css={styles.wrapper(isSideBarOpen)}>
      <AvailabilityStateButtonWrapper isTeam={isTeam} showAvailabilityContextMenu={showAvailabilityContextMenu}>
        <Avatar
          className={cx('see-through', {'user-details-avatar': !isTeam})}
          participant={user}
          fireAndForgetInvoker={fireAndForgetInvoker}
          avatarSize={AVATAR_SIZE.MEDIUM}
          avatarAlt={translate('selfProfileImageAlt')}
        />
      </AvailabilityStateButtonWrapper>

      <div css={styles.userDetailsWrapper(isSideBarOpen)}>
        {isTeam ? (
          <>
            <div css={styles.userDetails} data-uie-name="status-availability">
              <button
                css={styles.userFullName}
                onClick={event => {
                  return showAvailabilityContextMenu(event.nativeEvent);
                }}
              >
                <span data-uie-name="status-label" css={{...styles.userName, ...styles.textEllipsis}} title={userName}>
                  {userName}
                </span>
              </button>

              <UserVerificationBadges user={user} isSelfUser groupId={groupId} />
            </div>

            {showLegalHold && (
              <div css={styles.legalHold}>
                <LegalHoldDot
                  isPending={hasPendingLegalHold}
                  dataUieName={hasPendingLegalHold ? 'status-legal-hold-pending' : 'status-legal-hold'}
                  showText
                  isInteractive
                />
              </div>
            )}
          </>
        ) : (
          <div css={styles.userFullName}>
            <span
              css={styles.textEllipsis}
              data-uie-name="status-name"
              role="presentation"
              tabIndex={TabIndex.FOCUSABLE}
              title={userName}
            >
              {userName}
            </span>
          </div>
        )}
      </div>

      <div css={styles.userHandle(isSideBarOpen)} data-uie-name="user-handle">
        @{userHandle}
      </div>
    </div>
  );
};

export const UserDetails = memo(UserDetailsComponent);
