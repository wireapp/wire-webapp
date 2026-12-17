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

import {getMeetingsSidebarTabText} from './meetingsSidebarTab/getMeetingsSidebarTabText';
import {MeetingsSidebarTab} from './meetingsSidebarTab/meetingsSidebarTab';

import {useMeetingsSidebarStatus} from '../../../../../components/meeting/meetingsSidebarStatus/useMeetingsSidebarStatus';
import {useMeetingStore} from '../../../../../components/meeting/meetingStore/meetingStoreProvider';
import {useApplicationContext} from '../../../../rootProvider';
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
  const {clock, fireAndForgetInvoker, mainViewModel, translate} = useApplicationContext();
  const loadMeetings = useMeetingStore(state => {
    return state.loadMeetings;
  });
  const meetingSeries = useMeetingStore(state => {
    return state.meetingSeries;
  });
  const hasMeetingsLoadError = useMeetingStore(state => {
    return state.hasLoadError;
  });
  const status = useMeetingsSidebarStatus({
    clock,
    meetingSeries,
    hasLoadError: hasMeetingsLoadError,
    calls: mainViewModel.calling.callState.calls,
  });

  const openMeetings = (): void => {
    onChangeTab(SidebarTabs.MEETINGS);

    if (!isActive) {
      fireAndForgetInvoker.fireAndForget(loadMeetings);
    }
  };

  return (
    <MeetingsSidebarTab
      text={getMeetingsSidebarTabText(status, translate)}
      isActive={isActive}
      conversationTabIndex={conversationTabIndex}
      onOpen={openMeetings}
    />
  );
};
