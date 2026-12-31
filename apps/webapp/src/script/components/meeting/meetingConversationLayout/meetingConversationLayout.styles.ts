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

import type {CSSObject} from '@emotion/react';

import {meetingNotificationHostCollapsedOffset} from '../meetingNotificationHost/meetingNotificationHost.styles';

const callColumnWidth = 320;

export const layoutStyles: CSSObject = {
  display: 'flex',
  height: '100%',
  minHeight: 0,
  '@media (max-width: 640px)': {
    flexDirection: 'column-reverse',
  },
};

export const callColumnStyles = (hasNotifications: boolean): CSSObject => {
  return {
    flex: '0 0 auto',
    alignSelf: 'flex-end',
    maxWidth: callColumnWidth,
    minWidth: hasNotifications ? callColumnWidth : 0,
    paddingBottom: hasNotifications ? meetingNotificationHostCollapsedOffset : 0,
    '@media (max-width: 640px)': {
      alignSelf: 'stretch',
      minWidth: 0,
      maxWidth: 'none',
      paddingBottom: 0,
    },
  };
};

export const conversationWrapperStyles: CSSObject = {
  position: 'relative',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
};
