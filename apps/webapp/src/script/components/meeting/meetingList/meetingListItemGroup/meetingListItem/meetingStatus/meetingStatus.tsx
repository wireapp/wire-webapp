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

import {memo, type FunctionComponent} from 'react';

import {MeetingStatusView, type MeetingStatusViewProps} from './meetingStatusView';

import {useApplicationContext} from '../../../../../../page/rootProvider';

export type MeetingStatusProps = Omit<MeetingStatusViewProps, 'joinLabel' | 'participatingLabel'>;

const MeetingStatusComponent: FunctionComponent<MeetingStatusProps> = (props: MeetingStatusProps) => {
  const {translate} = useApplicationContext();

  return (
    <MeetingStatusView
      {...props}
      joinLabel={translate('callJoin')}
      participatingLabel={translate('meetings.meetingStatus.participating')}
    />
  );
};

export const MeetingStatus = memo(MeetingStatusComponent);
MeetingStatus.displayName = 'MeetingStatus';
