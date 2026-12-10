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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString} from '@sindresorhus/is';

import {avatarItemStyles} from './stackedAvatars.styles';

import type {User} from '../../../repositories/entity/user/user';
import {Tooltip} from '../../../uiKit/dataDisplay/tooltip/tooltip';
import {useUserName} from '../../userName/userName';
import {Avatar, AVATAR_SIZE} from '../avatar';

interface ParticipantAvatarTooltipProps {
  participant: User;
  fireAndForgetInvoker: FireAndForgetInvoker;
  getLabel?: (name: string) => string;
  index?: number;
  avatarSize: AVATAR_SIZE;
  avatarRingColor?: string;
}

export const ParticipantAvatarTooltip: FunctionComponent<ParticipantAvatarTooltipProps> = ({
  participant,
  fireAndForgetInvoker,
  getLabel,
  index = 0,
  avatarSize,
  avatarRingColor,
}: ParticipantAvatarTooltipProps) => {
  const name = useUserName(participant);
  const label = getLabel !== undefined ? getLabel(name) : name;

  return (
    <Tooltip
      body={label}
      css={isNonEmptyString(avatarRingColor) ? avatarItemStyles(index, avatarRingColor) : undefined}
    >
      <Avatar
        participant={participant}
        fireAndForgetInvoker={fireAndForgetInvoker}
        aria-label={label}
        // Prevent the avatar's native tooltip from duplicating the custom tooltip above.
        title={undefined}
        avatarSize={avatarSize}
        hideAvailabilityStatus
        noBadge
        className="cursor-default"
      />
    </Tooltip>
  );
};
