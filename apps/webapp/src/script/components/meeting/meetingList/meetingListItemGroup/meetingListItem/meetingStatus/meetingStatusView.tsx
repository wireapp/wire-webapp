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

import {
  joinButtonContainerStyles,
  joinButtonIconStyles,
  joinButtonStyles,
  participatingStatusIconStyles,
  participatingStatusStyles,
} from './meetingStatus.styles';

import {CallIcon} from '../../../../../../uiKit/dataDisplay/icon/callIcon';
import {Button, ButtonVariant} from '../../../../../../uiKit/inputs/button/button';
import {MeetingTemporalStatuses} from '../../../../utils/meetingStatusUtil';

export interface MeetingStatusViewProps {
  temporalStatus: MeetingTemporalStatuses;
  joinMeeting: () => void;
  isJoinDisabled: boolean;
  isCallActive: boolean;
  /** Id of the element naming the meeting, read after the Join button's own name. */
  joinDescribedBy?: string;
  joinLabel: string;
  /** Shown instead of the Join button while the user is in the call. */
  participatingLabel: string;
}

/** The Join button or the "participating" line of a meeting. It takes its labels as props, so it needs no app context. */
export const MeetingStatusView: FunctionComponent<MeetingStatusViewProps> = ({
  temporalStatus,
  joinMeeting,
  isJoinDisabled,
  isCallActive,
  joinDescribedBy,
  joinLabel,
  participatingLabel,
}: MeetingStatusViewProps) => {
  if (isCallActive) {
    return (
      <div css={participatingStatusStyles}>
        <CallIcon css={participatingStatusIconStyles} /> {participatingLabel}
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
          <CallIcon css={joinButtonIconStyles} /> {joinLabel}
        </Button>
      </div>
    );
  }

  return null;
};
