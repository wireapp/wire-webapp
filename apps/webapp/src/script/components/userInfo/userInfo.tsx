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

import type {ReactElement, ReactNode} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import cx from 'classnames';

import {User} from '../../repositories/entity/user/user';
import {Tooltip} from '../../uiKit/dataDisplay/tooltip/tooltip';
import {selfIndicator} from '../participantItemContent/participantItem.styles';
import {useUserName} from '../userName/userName';

type UserInfoProps = {
  readonly user: User;
  readonly className?: string;
  readonly dataUieName?: string;
  readonly selfString?: string;
  readonly title?: string;
  readonly isActive?: boolean;
  readonly children?: ReactNode;
  readonly showTruncatedNameTooltip?: boolean;
  readonly isNameFocusVisible?: boolean;
};

export function UserInfo(options: UserInfoProps): ReactElement {
  const {
    user,
    className,
    dataUieName,
    selfString,
    title,
    isActive = false,
    children,
    showTruncatedNameTooltip = false,
    isNameFocusVisible = false,
  } = options;

  const userName = useUserName(user);
  const nameTooltipBody = isNonEmptyString(title) ? title : userName;

  const nameSpan = (
    <span
      className={cx('conversation-list-cell-name', {'conversation-list-cell-name--active': isActive})}
      css={{userSelect: 'none'}}
      style={showTruncatedNameTooltip ? {display: 'block', width: '100%', minWidth: 0} : undefined}
      data-uie-name="status-label"
      title={showTruncatedNameTooltip ? undefined : (title ?? userName)}
    >
      {userName}
    </span>
  );

  const name = showTruncatedNameTooltip ? (
    <Tooltip body={nameTooltipBody} truncatedNameTooltip={{isNameFocusVisible}} style={{flex: '0 1 auto', minWidth: 0}}>
      {nameSpan}
    </Tooltip>
  ) : (
    nameSpan
  );

  const content = (
    <div data-uie-name={dataUieName} css={{alignItems: 'center', display: 'flex', minWidth: 0, overflow: 'hidden'}}>
      {name}

      {isNonEmptyString(selfString) && <span css={selfIndicator}>{selfString}</span>}

      {children}
    </div>
  );

  if (isNonEmptyString(className)) {
    return <div className={className}>{content}</div>;
  }

  return content;
}
