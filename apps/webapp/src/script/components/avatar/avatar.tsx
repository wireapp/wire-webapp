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
  HTMLProps,
  MouseEvent as ReactMouseEvent,
  KeyboardEvent as ReactKeyBoardEvent,
  type FunctionComponent,
} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {PlaceholderAvatar} from './placeholderAvatar/placeholderAvatar';
import {ServiceAvatar} from './serviceAvatar';
import {TemporaryGuestAvatar} from './temporaryGuestAvatar';
import {UserAvatar} from './userAvatar/userAvatar';

import {isAppOrServiceEntity} from '../../guards/service';
import {User} from '../../repositories/entity/user/user';
import {ServiceEntity} from '../../repositories/integration/serviceEntity';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {handleKeyDown, isKeyboardEvent, KEY} from '../../util/keyboardUtil';
import type {Translate} from '../../util/localizerUtil/translationTypes';

export enum AVATAR_SIZE {
  LARGE = 'avatar-l',
  MEDIUM = 'avatar-m',
  SMALL = 'avatar-s',
  X_LARGE = 'avatar-xl',
  X_SMALL = 'avatar-xs',
  XX_SMALL = 'avatar-xxs',
  XXX_SMALL = 'avatar-xxxs',
}

export enum STATE {
  BLOCKED = 'blocked',
  IGNORED = 'ignored',
  NONE = '',
  PENDING = 'pending',
  SELECTED = 'selected',
  SELF = 'self',
  UNKNOWN = 'unknown',
}

export const DIAMETER = {
  [AVATAR_SIZE.LARGE]: 72,
  [AVATAR_SIZE.MEDIUM]: 40,
  [AVATAR_SIZE.SMALL]: 28,
  [AVATAR_SIZE.X_LARGE]: 200,
  [AVATAR_SIZE.X_SMALL]: 24,
  [AVATAR_SIZE.XX_SMALL]: 20,
  [AVATAR_SIZE.XXX_SMALL]: 16,
};

export const INITIALS_SIZE = {
  [AVATAR_SIZE.LARGE]: 24,
  [AVATAR_SIZE.MEDIUM]: 16,
  [AVATAR_SIZE.SMALL]: 11,
  [AVATAR_SIZE.X_LARGE]: 32,
  [AVATAR_SIZE.X_SMALL]: 11,
  [AVATAR_SIZE.XX_SMALL]: 11,
  [AVATAR_SIZE.XXX_SMALL]: 8,
};

type AvatarBaseProps = HTMLProps<HTMLDivElement> & {
  avatarSize?: AVATAR_SIZE;
  avatarAlt?: string;
  noBadge?: boolean;
  noFilter?: boolean;
  isResponsive?: boolean;
  onAvatarClick?: (participant: User | ServiceEntity) => void;
  hideAvailabilityStatus?: boolean;
  hideProfilePicture?: boolean;
  translateFunction?: Translate;
};

type AvatarProps = AvatarBaseProps & {
  participant: User | ServiceEntity;
  fireAndForgetInvoker: FireAndForgetInvoker;
};

const Avatar: FunctionComponent<AvatarProps> = (options: AvatarProps) => {
  const {
    avatarSize = AVATAR_SIZE.LARGE,
    noBadge = false,
    noFilter = false,
    onAvatarClick,
    participant,
    fireAndForgetInvoker,
    translateFunction,
    isResponsive = false,
    ...props
  } = options;
  const handleAvatarInteraction = (
    event: ReactMouseEvent<HTMLDivElement, MouseEvent> | ReactKeyBoardEvent<HTMLDivElement>,
  ): void => {
    const parentNode = event.currentTarget.parentNode;
    if (parentNode !== null) {
      if (isKeyboardEvent(event)) {
        handleKeyDown({
          event,
          callback: () => {
            return onAvatarClick?.(participant);
          },
          keys: [KEY.ENTER, KEY.SPACE],
        });
        return;
      }
      onAvatarClick?.(participant);
    }
  };

  const {isTemporaryGuest, isTeamMember, isBlocked, isRequest, isIgnored, isCanceled, isUnknown} =
    // @ts-ignore
    useKoSubscribableChildren(participant, [
      'isTemporaryGuest',
      'isTeamMember',
      'isBlocked',
      'isRequest',
      'isIgnored',
      'isCanceled',
      'isUnknown',
    ]);

  if (isAppOrServiceEntity(participant)) {
    return (
      <ServiceAvatar
        avatarSize={avatarSize}
        fireAndForgetInvoker={fireAndForgetInvoker}
        participant={participant}
        onClick={handleAvatarInteraction}
        {...props}
      />
    );
  }

  if (!participant.isAvailable()) {
    return (
      <PlaceholderAvatar
        {...props}
        avatarSize={avatarSize}
        onClick={() => {
          return onAvatarClick?.(participant);
        }}
      />
    );
  }

  const isMe = participant.isMe;

  let avatarState = STATE.NONE;

  if (isMe) {
    avatarState = STATE.SELF;
  } else if (isTeamMember === true) {
    avatarState = STATE.NONE;
  } else if (isBlocked === true) {
    avatarState = STATE.BLOCKED;
  } else if (isRequest === true) {
    avatarState = STATE.PENDING;
  } else if (isIgnored === true) {
    avatarState = STATE.IGNORED;
  } else if (isCanceled === true || isUnknown === true) {
    avatarState = STATE.UNKNOWN;
  }

  if (isTemporaryGuest === true) {
    return (
      <TemporaryGuestAvatar
        avatarSize={avatarSize}
        noBadge={noBadge}
        onClick={handleAvatarInteraction}
        participant={participant}
        isResponsive={isResponsive}
        state={avatarState}
        {...props}
      />
    );
  }

  return (
    <UserAvatar
      avatarSize={avatarSize}
      noBadge={noBadge}
      noFilter={noFilter}
      fireAndForgetInvoker={fireAndForgetInvoker}
      onAvatarInteraction={handleAvatarInteraction}
      participant={participant}
      isResponsive={isResponsive}
      state={avatarState}
      translateFunction={translateFunction}
      {...props}
    />
  );
};

export {Avatar};
