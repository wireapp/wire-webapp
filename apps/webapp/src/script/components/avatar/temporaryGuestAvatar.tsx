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

import React from 'react';

import {AVATAR_SIZE, STATE, DIAMETER} from './avatar';
import {AvatarBackground} from './avatarBackground';
import {AvatarBadge} from './avatarBadge';
import {AvatarBorder} from './avatarBorder';
import {AvatarInitials} from './avatarInitials';
import {AvatarWrapper} from './avatarWrapper';
import {shouldShowBadge} from './userAvatar/userAvatar';

import {User} from '../../repositories/entity/user/user';
import {CSS_FILL_PARENT} from '../../util/cssMixin';

const extraLargeAvatarBorderWidthInPixels = 4;
const timerViewBoxSize = 32;
const diameterToRadiusDivisor = 2;
const timerViewBoxRadius = 16;
const circleRadiusToDiameterMultiplier = 2;

interface TemporaryGuestAvatarProps extends React.HTMLProps<HTMLDivElement> {
  avatarSize: AVATAR_SIZE;
  noBadge?: boolean;
  onClick?: (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  participant: User;
  isResponsive?: boolean;
  state: STATE;
}

const TemporaryGuestAvatar: React.FunctionComponent<TemporaryGuestAvatarProps> = options => {
  const {avatarSize, noBadge, onClick, participant, isResponsive, state, ...props} = options;
  const borderScale = 0.9916;
  const finalBorderWidth = avatarSize === AVATAR_SIZE.X_LARGE ? extraLargeAvatarBorderWidthInPixels : 1;
  const remainingTime = participant.expirationRemaining();
  const normalizedRemainingTime = remainingTime / User.CONFIG.TEMPORARY_GUEST.LIFETIME;

  const borderWidth = (finalBorderWidth / DIAMETER[avatarSize]) * timerViewBoxSize;
  const borderRadius = (timerViewBoxRadius - borderWidth / diameterToRadiusDivisor) * borderScale;
  const timerLength = borderRadius * Math.PI * circleRadiusToDiameterMultiplier;
  const timerOffset = timerLength * (normalizedRemainingTime - 1);

  return (
    <AvatarWrapper
      avatarSize={avatarSize}
      color="rgba(50,54,57,0.08)"
      data-uie-name="element-avatar-temporary-guest"
      data-uie-value={participant.id}
      data-uie-status={state}
      onClick={onClick}
      title={participant.name()}
      isResponsive
      {...props}
    >
      <AvatarBackground />
      <AvatarInitials
        color="var(--background)"
        avatarSize={avatarSize}
        initials={participant.initials()}
        isResponsive
      />
      {noBadge !== true && shouldShowBadge(avatarSize, state) && <AvatarBadge state={state} />}
      <AvatarBorder />
      <svg
        aria-hidden="true"
        css={{
          ...CSS_FILL_PARENT,
          position: 'absolute',
        }}
        data-uie-name="element-avatar-guest-expiration-circle"
        viewBox="0 0 32 32"
        stroke={participant.accent_color()}
      >
        <circle
          cx="16"
          cy="16"
          transform="rotate(-90 16 16)"
          fill="none"
          strokeDasharray={timerLength}
          strokeDashoffset={timerOffset}
          r={borderRadius}
          strokeWidth={borderWidth}
        />
      </svg>
    </AvatarWrapper>
  );
};

export {TemporaryGuestAvatar};
