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

import {addDays, startOfDay} from 'date-fns';
import {maybe} from 'true-myth';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {compareMeetingInstances} from '../selectors/getMeetingInstancePage';
import {getMeetingInstancesInRange} from '../selectors/getMeetingInstancesInRange';
import {MEETING_REMINDER_OFFSET_MS} from '../selectors/getNextSchedulableMeetingReminder';
import type {MeetingInstance} from '../types/meetingInstance';
import type {MeetingSeries} from '../types/meetingSeries';
import {getMeetingTemporalStatusAt, MeetingTemporalStatuses} from '../utils/meetingStatusUtil';

/** Pill of the Meetings entry, in priority order: live, then soon, then none. */
export type MeetingsSidebarSignal =
  | {readonly type: 'none'}
  | {readonly type: 'soon'; readonly meetingInstance: MeetingInstance; readonly minutesUntilStart: number}
  | {readonly type: 'live'; readonly meetingInstance: MeetingInstance};

export interface MeetingsSidebarStatus {
  readonly upcomingCount: number;
  readonly signal: MeetingsSidebarSignal;
}

export interface MeetingsSidebarStatusInput {
  readonly meetingInstances: readonly MeetingInstance[];
  readonly nowInMilliseconds: number;
  readonly isSelfInMeetingCall: (qualifiedConversationId: QualifiedId) => boolean;
}

/** Status shown when nothing is planned, or when the meetings failed to load. */
export const emptyMeetingsSidebarStatus: MeetingsSidebarStatus = {upcomingCount: 0, signal: {type: 'none'}};

const soonWindowInMilliseconds = MEETING_REMINDER_OFFSET_MS;
const millisecondsPerMinute = 60_000;
/** The list ends after the next day, so a countdown that runs past midnight still finds its meeting. */
const daysOfOccurrences = 2;

const hasValidTimes = (instance: MeetingInstance): boolean => {
  return Number.isFinite(instance.start.getTime()) && Number.isFinite(instance.end.getTime());
};

const getStartOfNextDay = (nowInMilliseconds: number): number => {
  return addDays(startOfDay(new Date(nowInMilliseconds)), 1).getTime();
};

/** Occurrences the status can need on a day: ongoing at its start, starting on it or on the next day. */
export const getMeetingsSidebarInstances = (
  meetingSeries: readonly MeetingSeries[],
  dayStartInMilliseconds: number,
): readonly MeetingInstance[] => {
  const durations = meetingSeries
    .map(series => {
      return series.duration_ms;
    })
    .filter(Number.isFinite);
  const from = new Date(dayStartInMilliseconds - Math.max(0, ...durations));
  const to = addDays(new Date(dayStartInMilliseconds), daysOfOccurrences);

  return meetingSeries
    .flatMap(series => {
      return getMeetingInstancesInRange(series, from, to);
    })
    .filter(hasValidTimes)
    .toSorted(compareMeetingInstances);
};

/** In the meeting's call from ten minutes before its start on: the meeting is attended, not upcoming or live. */
const isAttending = (
  instance: MeetingInstance,
  nowInMilliseconds: number,
  isSelfInMeetingCall: MeetingsSidebarStatusInput['isSelfInMeetingCall'],
): boolean => {
  return (
    instance.start.getTime() - nowInMilliseconds <= soonWindowInMilliseconds &&
    isSelfInMeetingCall(instance.meetingSeries.qualified_conversation)
  );
};

const isOngoing = (instance: MeetingInstance, nowInMilliseconds: number): boolean => {
  return (
    getMeetingTemporalStatusAt(new Date(nowInMilliseconds), instance.start, instance.end) ===
    MeetingTemporalStatuses.ON_GOING
  );
};

/** Derives the sidebar status from the day's occurrences, the current time and the calls of the self user. */
export const getMeetingsSidebarStatus = (input: MeetingsSidebarStatusInput): MeetingsSidebarStatus => {
  const {meetingInstances, nowInMilliseconds, isSelfInMeetingCall} = input;
  const startOfNextDay = getStartOfNextDay(nowInMilliseconds);
  const isJoinedEarly = (instance: MeetingInstance): boolean => {
    return isAttending(instance, nowInMilliseconds, isSelfInMeetingCall);
  };
  const upcomingCount = meetingInstances.filter(instance => {
    const start = instance.start.getTime();

    return start > nowInMilliseconds && start < startOfNextDay && !isJoinedEarly(instance);
  }).length;
  const live = maybe.find(instance => {
    return isOngoing(instance, nowInMilliseconds) && !isJoinedEarly(instance);
  }, meetingInstances);

  if (maybe.isJust(live)) {
    return {upcomingCount, signal: {type: 'live', meetingInstance: live.value}};
  }

  const next = maybe.find(instance => {
    return instance.start.getTime() > nowInMilliseconds && !isJoinedEarly(instance);
  }, meetingInstances);

  return next
    .map((instance): MeetingsSidebarStatus => {
      const millisecondsUntilStart = instance.start.getTime() - nowInMilliseconds;

      if (millisecondsUntilStart > soonWindowInMilliseconds) {
        return {upcomingCount, signal: {type: 'none'}};
      }

      return {
        upcomingCount,
        signal: {
          type: 'soon',
          meetingInstance: instance,
          minutesUntilStart: Math.ceil(millisecondsUntilStart / millisecondsPerMinute),
        },
      };
    })
    .unwrapOr({upcomingCount, signal: {type: 'none'}});
};

/** Milliseconds until the status can change, at the latest at local midnight. */
export const getMillisecondsUntilMeetingsSidebarStatusChange = (
  meetingInstances: readonly MeetingInstance[],
  nowInMilliseconds: number,
): number => {
  const candidates = [getStartOfNextDay(nowInMilliseconds) - nowInMilliseconds];
  const next = maybe.find(instance => {
    return instance.start.getTime() > nowInMilliseconds;
  }, meetingInstances);

  if (maybe.isJust(next)) {
    const millisecondsUntilStart = next.value.start.getTime() - nowInMilliseconds;
    const isCountingDown = millisecondsUntilStart <= soonWindowInMilliseconds;

    candidates.push(
      isCountingDown
        ? ((millisecondsUntilStart - 1) % millisecondsPerMinute) + 1
        : millisecondsUntilStart - soonWindowInMilliseconds,
    );
  }

  for (const instance of meetingInstances) {
    if (isOngoing(instance, nowInMilliseconds)) {
      candidates.push(instance.end.getTime() - nowInMilliseconds + 1);
    }
  }

  return Math.min(...candidates);
};

/** Most meetings listed in the peek; the rest is summed up in a "+N more" line. */
export const meetingsSidebarPeekMaximumRows = 4;

/** One meeting listed in the peek: soon, upcoming, live (not in its call) or attending (in its call). */
export type MeetingsSidebarPeekRowModel =
  | {
      readonly tone: 'soon' | 'upcoming';
      readonly meetingInstance: MeetingInstance;
      readonly minutesUntilStart: number;
    }
  | {readonly tone: 'live' | 'attending'; readonly meetingInstance: MeetingInstance};

export interface MeetingsSidebarPeekSelection {
  readonly earlierCount: number;
  readonly rows: readonly MeetingsSidebarPeekRowModel[];
  readonly moreCount: number;
}

/** Meetings that touch today: started today, or still running after midnight. */
const getTodayInstances = (
  meetingInstances: readonly MeetingInstance[],
  nowInMilliseconds: number,
): readonly MeetingInstance[] => {
  const dayStart = startOfDay(new Date(nowInMilliseconds)).getTime();
  const startOfNextDay = getStartOfNextDay(nowInMilliseconds);

  return meetingInstances.filter(instance => {
    return instance.start.getTime() < startOfNextDay && instance.end.getTime() > dayStart;
  });
};

const toPeekRowModel = (
  meetingInstance: MeetingInstance,
  nowInMilliseconds: number,
  isSelfInMeetingCall: MeetingsSidebarStatusInput['isSelfInMeetingCall'],
): MeetingsSidebarPeekRowModel => {
  if (isAttending(meetingInstance, nowInMilliseconds, isSelfInMeetingCall)) {
    return {tone: 'attending', meetingInstance};
  }

  if (isOngoing(meetingInstance, nowInMilliseconds)) {
    return {tone: 'live', meetingInstance};
  }

  const millisecondsUntilStart = meetingInstance.start.getTime() - nowInMilliseconds;

  return {
    tone: millisecondsUntilStart <= soonWindowInMilliseconds ? 'soon' : 'upcoming',
    meetingInstance,
    minutesUntilStart: Math.ceil(millisecondsUntilStart / millisecondsPerMinute),
  };
};

/** Splits today's meetings into the finished ones, at most four listed in start order, and the rest. */
export const getMeetingsSidebarPeekSelection = (input: MeetingsSidebarStatusInput): MeetingsSidebarPeekSelection => {
  const {meetingInstances, nowInMilliseconds, isSelfInMeetingCall} = input;
  let earlierCount = 0;
  const listed: MeetingsSidebarPeekRowModel[] = [];

  for (const meetingInstance of getTodayInstances(meetingInstances, nowInMilliseconds)) {
    const isPast = meetingInstance.end.getTime() < nowInMilliseconds;

    if (isPast && !isSelfInMeetingCall(meetingInstance.meetingSeries.qualified_conversation)) {
      earlierCount += 1;
      continue;
    }

    listed.push(toPeekRowModel(meetingInstance, nowInMilliseconds, isSelfInMeetingCall));
  }

  return {
    earlierCount,
    rows: listed.slice(0, meetingsSidebarPeekMaximumRows),
    moreCount: Math.max(0, listed.length - meetingsSidebarPeekMaximumRows),
  };
};

/** Milliseconds until a row of the open peek can change: a countdown minute, a start, an end, or midnight. */
export const getMillisecondsUntilMeetingsSidebarPeekChange = (
  meetingInstances: readonly MeetingInstance[],
  nowInMilliseconds: number,
): number => {
  const candidates = [getStartOfNextDay(nowInMilliseconds) - nowInMilliseconds];

  for (const instance of getTodayInstances(meetingInstances, nowInMilliseconds)) {
    const millisecondsUntilStart = instance.start.getTime() - nowInMilliseconds;
    const millisecondsUntilEnd = instance.end.getTime() - nowInMilliseconds;

    if (millisecondsUntilStart > 0) {
      candidates.push(((millisecondsUntilStart - 1) % millisecondsPerMinute) + 1);
    } else if (millisecondsUntilEnd >= 0) {
      candidates.push(millisecondsUntilEnd + 1);
    }
  }

  return Math.min(...candidates);
};
