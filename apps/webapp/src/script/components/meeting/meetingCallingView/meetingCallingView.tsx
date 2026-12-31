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

import {container} from 'tsyringe';

import {dockedMeetingCallingViewStyles, meetingCallingViewStyles} from './meetingCallingView.styles';

import {useApplicationContext, useMainViewModel} from '../../../page/rootProvider';
import {CallState} from '../../../repositories/calling/callState';
import {TeamState} from '../../../repositories/team/teamState';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {CallingCell} from '../../calling/callingCell/callingCell';
import {useMeetingNotificationStore} from '../meetingNotificationStore/meetingNotificationStore';

type MeetingCallingViewProps = {
  readonly isDocked?: boolean;
};

export const MeetingCallingView: FunctionComponent<MeetingCallingViewProps> = ({
  isDocked = false,
}: MeetingCallingViewProps) => {
  const {mainViewModel} = useApplicationContext();
  const {calling: callingViewModel} = useMainViewModel();
  const {properties: propertiesRepository} = mainViewModel.content.repositories;
  const callState = container.resolve(CallState);
  const teamState = container.resolve(TeamState);
  const {activeCalls} = useKoSubscribableChildren(callState, ['activeCalls']);
  const {classifiedDomains} = useKoSubscribableChildren(teamState, ['classifiedDomains']);
  const {callingRepository} = callingViewModel;
  const hasMeetingNotifications = useMeetingNotificationStore(state => {
    return state.notifications.length > 0;
  });

  if (activeCalls.length === 0) {
    return null;
  }

  return (
    <div
      css={isDocked ? dockedMeetingCallingViewStyles : meetingCallingViewStyles(hasMeetingNotifications)}
      data-uie-name="meeting-calling-view"
    >
      {activeCalls.map(call => {
        return (
          <CallingCell
            key={`${call.conversation.qualifiedId.id}-${call.conversation.qualifiedId.domain}`}
            classifiedDomains={classifiedDomains}
            call={call}
            callActions={callingViewModel.callActions}
            callingRepository={callingRepository}
            propertiesRepository={propertiesRepository}
            isFullUi
            isNotificationHostVisible={false}
            hasAccessToCamera={callingViewModel.hasAccessToCamera()}
          />
        );
      })}
    </div>
  );
};
