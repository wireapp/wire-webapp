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

import React, {type FunctionComponent} from 'react';

import {isUndefined} from '@sindresorhus/is';

import {
  selfIndicator,
  ellipsis,
  nameWrapper,
  chevronIcon,
  contentText,
  wrapper,
} from './callParticipantItemContent.styles';

import {useApplicationContext} from '../../../../page/rootProvider';
import {User} from '../../../../repositories/entity/user/user';
import {TabIndex} from '../../../../uiKit/utils/enums';
import {capitalizeFirstChar} from '../../../../util/stringUtil';
import * as Icon from '../../../icon';
import {UserInfo} from '../../../userInfo/userInfo';

interface CallParticipantItemContentProps {
  user: User;
  isAudioEstablished: boolean;
  isSelf?: boolean;
  subtitle?: string;
  nameAccessory?: React.ReactNode;
  showContextMenu: boolean;
  onDropdownClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

export const CallParticipantItemContent: FunctionComponent<CallParticipantItemContentProps> = ({
  user,
  isAudioEstablished,
  isSelf = false,
  subtitle,
  nameAccessory,
  showContextMenu,
  onDropdownClick,
}: CallParticipantItemContentProps) => {
  const {translate} = useApplicationContext();
  const selfString = `(${capitalizeFirstChar(translate('conversationYouNominative'))})`;

  return (
    <div css={wrapper}>
      <div css={contentText}>
        <div css={nameWrapper(isAudioEstablished)}>
          <UserInfo user={user} css={[ellipsis]} dataUieName="status-name" />
          {isSelf && <div css={selfIndicator}>{selfString}</div>}
          {nameAccessory}
          {isAudioEstablished && showContextMenu && (
            <button
              data-hover-class="chevron-icon"
              tabIndex={TabIndex.UNFOCUSABLE}
              css={chevronIcon}
              onClick={onDropdownClick}
              type="button"
              data-uie-name="participant-menu-icon"
            >
              <Icon.ChevronIcon />
            </button>
          )}
        </div>
        {!isUndefined(subtitle) && subtitle.length > 0 && (
          <small css={{color: 'var(--gray-60)', fontSize: 11, fontWeight: 'normal', marginTop: 2}}>{subtitle}</small>
        )}
      </div>
    </div>
  );
};
