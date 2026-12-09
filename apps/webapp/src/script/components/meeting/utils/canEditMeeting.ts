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

import {TZDate} from '@date-fns/tz';
import {addDays} from 'date-fns';

import type {User} from '../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import type {MeetingInstance} from '../types/meetingInstance';
import type {MeetingSeries} from '../types/meetingSeries';

export const isMeetingHost = (meetingSeries: MeetingSeries, selfUser: User): boolean => {
  return matchQualifiedIds(meetingSeries.qualified_creator, selfUser.qualifiedId);
};

export const canRotateMeetingLink = (
  meetingInstance: MeetingInstance,
  selfUser: User,
  nowMilliseconds: number,
): boolean => {
  const {meetingSeries} = meetingInstance;
  const recurrenceDays = {
    daily: 1,
    weekly: 7,
    everyTwoWeeks: 14,
    everyFourWeeks: 28,
  } as const;
  const nextStart =
    meetingSeries.recurrence === 'doesNotRepeat'
      ? undefined
      : addDays(
          new TZDate(meetingInstance.start.getTime(), meetingSeries.tzid),
          recurrenceDays[meetingSeries.recurrence],
        );
  const hasUpcomingInstance =
    meetingInstance.start.getTime() > nowMilliseconds ||
    (nextStart !== undefined &&
      nextStart.getTime() > nowMilliseconds &&
      (meetingSeries.recurrence_until === undefined ||
        nextStart.getTime() <= Date.parse(meetingSeries.recurrence_until)));

  return isMeetingHost(meetingSeries, selfUser) && hasUpcomingInstance;
};

/**
 * Edit is allowed per list row: the host may edit an instance until it ends.
 *
 * The edit form is prefilled from the edit anchor instance for recurring series
 * ({@link mapMeetingInstanceToScheduleFormState}); the series `qualified_id` is used for the update.
 */
export const canEditMeeting = (meetingInstance: MeetingInstance, selfUser: User, nowMilliseconds: number): boolean => {
  const instanceHasNotEnded = nowMilliseconds < meetingInstance.end.getTime();

  return isMeetingHost(meetingInstance.meetingSeries, selfUser) && instanceHasNotEnded;
};
