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

import type {FunctionComponent, ReactNode} from 'react';

import {callColumnStyles, conversationWrapperStyles, layoutStyles} from './meetingConversationLayout.styles';

import {useMatchMedia} from '../../../uiKit/layout/matchMedia/matchMedia';
import {MeetingCallingView} from '../meetingCallingView/meetingCallingView';
import {useMeetingNotificationStore} from '../meetingNotificationStore/meetingNotificationStore';

interface MeetingConversationLayoutProps {
  readonly children: ReactNode;
  readonly contentShowsCallsOnSmallScreens?: boolean;
}

export const MeetingConversationLayout: FunctionComponent<MeetingConversationLayoutProps> = ({
  children,
  contentShowsCallsOnSmallScreens = false,
}: MeetingConversationLayoutProps) => {
  const isSmallScreen = useMatchMedia('max-width: 640px');

  const hasNotifications = useMeetingNotificationStore(state => {
    return state.notifications.length > 0;
  });

  return (
    <div css={layoutStyles} data-uie-name="meeting-conversation">
      {!(isSmallScreen && contentShowsCallsOnSmallScreens) && (
        <div css={callColumnStyles(hasNotifications)} data-uie-name="meeting-conversation-call-column">
          <MeetingCallingView isDocked />
        </div>
      )}
      <div css={conversationWrapperStyles}>{children}</div>
    </div>
  );
};
