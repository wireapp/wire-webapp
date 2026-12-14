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

import {
  joinButtonContainerStyles,
  joinButtonIconStyles,
  joinButtonStyles,
  participatingStatusIconStyles,
  participatingStatusStyles,
} from './meetingStatus.styles';

import {useApplicationContext} from '../../../../../../page/rootProvider';
import {CallIcon} from '../../../../../../uiKit/dataDisplay/icon/callIcon';
import {Button, ButtonVariant} from '../../../../../../uiKit/inputs/button/button';
import {MeetingTemporalStatuses} from '../../../../utils/meetingStatusUtil';

export interface MeetingStatusProps {
  temporalStatus: MeetingTemporalStatuses;
  joinMeeting: () => void;
  isJoinDisabled: boolean;
  isCallActive: boolean;
  /** Id of the element naming the meeting, read after the Join button's own name. */
  joinDescribedBy?: string;
}

const MeetingStatusComponent: FunctionComponent<MeetingStatusProps> = ({
  temporalStatus,
  joinMeeting,
  isJoinDisabled,
  isCallActive,
  joinDescribedBy,
}: MeetingStatusProps) => {
  const {translate} = useApplicationContext();

  if (isCallActive) {
    return (
      <div css={participatingStatusStyles}>
        <CallIcon css={participatingStatusIconStyles} /> {translate('meetings.meetingStatus.participating')}
      </div>
    );
  }

  if (temporalStatus === MeetingTemporalStatuses.ON_GOING) {
    return (
      <div css={joinButtonContainerStyles}>
        <Button
          css={joinButtonStyles}
          variant={ButtonVariant.PRIMARY}
          onClick={joinMeeting}
          disabled={isJoinDisabled}
          aria-describedby={joinDescribedBy}
          data-uie-name="join-meeting-call"
        >
          <CallIcon css={joinButtonIconStyles} /> {translate('callJoin')}
        </Button>
      </div>
    );
  }

  return null;
};

export const MeetingStatus = memo(MeetingStatusComponent);
MeetingStatus.displayName = 'MeetingStatus';
