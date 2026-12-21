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

import type React from 'react';

import cx from 'classnames';

import {User} from '../../repositories/entity/user/user';
import {Tooltip} from '../../uiKit/dataDisplay/tooltip/tooltip';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {selfIndicator} from '../participantItemContent/participantItem.styles';
import {UserName} from '../userName/userName';

interface UserInfoProps {
  user: User;
  className?: string;
  dataUieName?: string;
  selfString?: string;
  title?: string;
  isActive?: boolean;
  children?: React.ReactNode;
  /** When set, the name is shown in a delayed custom Tooltip (matching the group/channel row) instead of a native `title` tooltip. */
  tooltipDelay?: number;
}

export function UserInfo(options: UserInfoProps): React.ReactElement {
  const {user, className, dataUieName, selfString, title, isActive = false, children, tooltipDelay} = options;

  const {name} = useKoSubscribableChildren(user, ['name']);

  const nameSpan = (
    <span
      className={cx('conversation-list-cell-name', {'conversation-list-cell-name--active': isActive})}
      css={{userSelect: 'none'}}
      style={tooltipDelay === undefined ? undefined : {display: 'block', width: '100%'}}
      data-uie-name="status-label"
      title={tooltipDelay === undefined ? (title ?? name) : undefined}
    >
      <UserName user={user} />
    </span>
  );

  const content = (
    <span data-uie-name={dataUieName} css={{alignItems: 'center', display: 'flex', overflow: 'hidden'}}>
      {tooltipDelay === undefined ? (
        nameSpan
      ) : (
        <Tooltip body={title ?? name} delay={tooltipDelay} anchor="pointer" style={{width: '100%'}}>
          {nameSpan}
        </Tooltip>
      )}

      {selfString !== undefined && selfString !== '' && <span css={selfIndicator}>{selfString}</span>}

      {children}
    </span>
  );

  if (className !== undefined && className !== '') {
    return <span className={className}>{content}</span>;
  }

  return content;
}
