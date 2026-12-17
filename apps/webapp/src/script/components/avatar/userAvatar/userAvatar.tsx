/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import {
  MouseEvent as ReactMouseEvent,
  KeyboardEvent as ReactKeyBoardEvent,
  type FunctionComponent,
  useContext,
} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString, isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {Availability as AvailabilityType} from '@wireapp/protocol-messaging';

import {RootContext} from '../../../page/rootProvider';
import {User} from '../../../repositories/entity/user/user';
import {TeamState} from '../../../repositories/team/teamState';
import {COLOR} from '../../../uiKit/identity/colors/colors';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {AvailabilityIcon} from '../../availabilityIcon/availability';
import {useUserName} from '../../userName/userName';
import {AVATAR_SIZE, STATE} from '../avatar';
import {AvatarBackground} from '../avatarBackground';
import {AvatarBadge} from '../avatarBadge';
import {AvatarBorder} from '../avatarBorder';
import {AvatarImage} from '../avatarImage';
import {AvatarInitials} from '../avatarInitials';
import {AvatarWrapper} from '../avatarWrapper';

interface UserAvatarProps {
  avatarSize: AVATAR_SIZE;
  avatarAlt?: string;
  noBadge?: boolean;
  noFilter?: boolean;
  isResponsive?: boolean;
  onAvatarInteraction?: (
    event: ReactMouseEvent<HTMLDivElement, MouseEvent> | ReactKeyBoardEvent<HTMLDivElement>,
  ) => void;
  participant: User;
  state: STATE;
  hideAvailabilityStatus?: boolean;
  hideProfilePicture?: boolean;
  teamState?: TeamState;
  fireAndForgetInvoker: FireAndForgetInvoker;
  translateFunction?: Translate;
}

export const shouldShowBadge = (size: AVATAR_SIZE, state: STATE): boolean => {
  const isTooSmall = [AVATAR_SIZE.XX_SMALL, AVATAR_SIZE.XXX_SMALL].includes(size);
  const isBadgeState = [STATE.PENDING, STATE.BLOCKED].includes(state);
  return !isTooSmall && isBadgeState;
};

const getIconSize = (size: AVATAR_SIZE): string => {
  if (size === AVATAR_SIZE.X_LARGE) {
    return '116px';
  }

  return '16px';
};

export const UserAvatar: FunctionComponent<UserAvatarProps> = ({
  participant,
  avatarSize,
  avatarAlt = '',
  noBadge,
  noFilter,
  isResponsive = false,
  state,
  onAvatarInteraction,
  fireAndForgetInvoker,
  hideAvailabilityStatus = false,
  hideProfilePicture = false,
  translateFunction: suppliedTranslateFunction,
  teamState,
  ...props
}: UserAvatarProps) => {
  if (isUndefined(teamState)) {
    container.resolve(TeamState);
  }
  const applicationContext = useContext(RootContext);
  const translate = suppliedTranslateFunction ?? applicationContext?.translate;
  if (isNullOrUndefined(translate)) {
    throw new Error('RootContext has not been set');
  }
  const isImageGrey = noFilter !== true && [STATE.BLOCKED, STATE.IGNORED, STATE.PENDING, STATE.UNKNOWN].includes(state);
  const isBlocked = state === STATE.BLOCKED;
  const backgroundColor = state === STATE.UNKNOWN ? COLOR.GRAY : undefined;
  const displayName = useUserName(participant, translate);
  const {
    availability,
    mediumPictureResource,
    previewPictureResource,
    accent_color: accentColor,
    initials,
  } = useKoSubscribableChildren(participant, [
    'availability',
    'mediumPictureResource',
    'previewPictureResource',
    'accent_color',
    'initials',
  ]);
  const avatarImgAlt = isNonEmptyString(avatarAlt) ? avatarAlt : `${translate('userProfileImageAlt')} ${displayName}`;

  const hasAvailabilityState = typeof availability === 'number' && availability !== AvailabilityType.Type.NONE;

  return (
    <AvatarWrapper
      avatarSize={avatarSize}
      color={accentColor}
      data-uie-name="element-avatar-user"
      data-uie-value={participant.id}
      data-uie-status={state}
      onClick={onAvatarInteraction}
      onKeyDown={onAvatarInteraction}
      title={displayName}
      isResponsive={isResponsive}
      {...props}
    >
      <AvatarBackground backgroundColor={backgroundColor} />

      {isNonEmptyString(initials) && <AvatarInitials avatarSize={avatarSize} initials={initials} />}
      {!hideProfilePicture && (
        <AvatarImage
          avatarSize={avatarSize}
          avatarAlt={avatarImgAlt}
          fireAndForgetInvoker={fireAndForgetInvoker}
          backgroundColor={backgroundColor}
          isGrey={isImageGrey}
          mediumPicture={mediumPictureResource}
          previewPicture={previewPictureResource}
        />
      )}
      {noBadge !== true && shouldShowBadge(avatarSize, state) && (
        <AvatarBadge state={state} iconSize={getIconSize(avatarSize)} />
      )}

      {(!isImageGrey || isBlocked) && <AvatarBorder isTransparent={!isBlocked} />}

      {!hideAvailabilityStatus && hasAvailabilityState && (
        <AvailabilityIcon availability={availability} avatarSize={avatarSize} />
      )}
    </AvatarWrapper>
  );
};
