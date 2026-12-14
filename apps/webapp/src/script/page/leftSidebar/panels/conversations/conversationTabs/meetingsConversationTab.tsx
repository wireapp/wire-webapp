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

import {useMeetingStore} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import {CallIcon} from '../../../../../uiKit/dataDisplay/icon/callIcon';
import {useApplicationContext} from '../../../../rootProvider';
import {ConversationTab} from '../conversationTab/conversationTab';
import {SidebarTabs} from '../useSidebarStore';

type MeetingsConversationTabProps = {
  conversationTabIndex: number;
  isActive: boolean;
  onChangeTab: (tab: SidebarTabs) => void;
};

export const MeetingsConversationTab: FunctionComponent<MeetingsConversationTabProps> = ({
  conversationTabIndex,
  isActive,
  onChangeTab,
}: MeetingsConversationTabProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const loadMeetings = useMeetingStore(state => {
    return state.loadMeetings;
  });

  const openMeetings = (): void => {
    onChangeTab(SidebarTabs.MEETINGS);

    if (!isActive) {
      fireAndForgetInvoker.fireAndForget(loadMeetings);
    }
  };

  return (
    <ConversationTab
      title={translate('meetings.navigation.title')}
      label={translate('meetings.navigation.label')}
      type={SidebarTabs.MEETINGS}
      Icon={<CallIcon />}
      onChangeTab={openMeetings}
      conversationTabIndex={conversationTabIndex}
      dataUieName="go-meetings"
      isActive={isActive}
    />
  );
};
