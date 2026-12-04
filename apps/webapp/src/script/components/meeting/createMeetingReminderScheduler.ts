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

import type {Clock} from '@enormora/clock/clock';
import {isUndefined} from '@sindresorhus/is';
import {maybe} from 'true-myth';

import {getDueMeetingReminder, getNextSchedulableMeetingReminder} from './selectors/getNextSchedulableMeetingReminder';
import type {MeetingSeries} from './types/meetingSeries';
import {toMeetingIdKey} from './utils/toMeetingIdKey';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {getLogger} from '../../util/logger';

export const MEETING_REMINDER_MAX_TIMEOUT_DELAY_MS = 2_147_483_647;
const logger = getLogger('MeetingReminderScheduler');

export type MeetingReminderFirePayload = {
  qualifiedId: QualifiedId;
  qualifiedConversationId: QualifiedId;
  meetingTitle: string;
  meetingStartTime: string;
  qualifiedCreator: QualifiedId;
};

export type CreateMeetingReminderSchedulerDependencies = {
  clock: Clock;
  onReminder: (payload: MeetingReminderFirePayload) => void;
};

export type MeetingReminderScheduler = {
  sync: (meetingSeries: readonly MeetingSeries[]) => void;
  reconcile: (meetingSeries: readonly MeetingSeries[]) => void;
  invalidate: (meetingId: QualifiedId) => void;
  stop: () => void;
};

type ScheduledMeetingReminder = {
  timeoutId: ReturnType<Clock['setTimeout']> | undefined;
  fireAt: number;
  occurrenceStartMs: number;
  meeting: MeetingSeries;
};

const toFiredOccurrenceKey = (meetingKey: string, occurrenceStartMs: number): string => {
  return `${meetingKey}:${occurrenceStartMs}`;
};

const toReminderPayload = (meeting: MeetingSeries, occurrenceStartMs: number): MeetingReminderFirePayload => {
  return {
    qualifiedId: meeting.qualified_id,
    qualifiedConversationId: meeting.qualified_conversation,
    meetingTitle: meeting.title,
    meetingStartTime: new Date(occurrenceStartMs).toISOString(),
    qualifiedCreator: meeting.qualified_creator,
  };
};

export const createMeetingReminderScheduler = ({
  clock,
  onReminder,
}: CreateMeetingReminderSchedulerDependencies): MeetingReminderScheduler => {
  const scheduled = new Map<string, ScheduledMeetingReminder>();
  const firedOccurrenceKeys = new Set<string>();
  const invalidatedMeetingKeys = new Set<string>();

  const hasFiredOccurrence = (meetingKey: string, occurrenceStartMs: number): boolean => {
    return firedOccurrenceKeys.has(toFiredOccurrenceKey(meetingKey, occurrenceStartMs));
  };

  const clearTimeoutIfScheduled = (scheduledReminder: ScheduledMeetingReminder): void => {
    if (!isUndefined(scheduledReminder.timeoutId)) {
      clock.clearTimeout(scheduledReminder.timeoutId);
    }
  };

  const unschedule = (meetingKey: string): void => {
    const scheduledReminder = scheduled.get(meetingKey);

    if (!isUndefined(scheduledReminder)) {
      logger.info('meeting reminder timer cleared', {
        meetingId: meetingKey,
        occurrenceStart: new Date(scheduledReminder.occurrenceStartMs).toISOString(),
        fireAt: new Date(scheduledReminder.fireAt).toISOString(),
      });
      clearTimeoutIfScheduled(scheduledReminder);
      scheduled.delete(meetingKey);
    }
  };

  const armTimeout = (meetingKey: string): void => {
    const scheduledReminder = scheduled.get(meetingKey);

    if (isUndefined(scheduledReminder)) {
      return;
    }

    clearTimeoutIfScheduled(scheduledReminder);

    const delayInMilliseconds = Math.max(0, scheduledReminder.fireAt - clock.currentUnixEpochMilliseconds);
    scheduledReminder.timeoutId = clock.setTimeout(
      () => {
        return onTimeout(meetingKey);
      },
      Math.min(delayInMilliseconds, MEETING_REMINDER_MAX_TIMEOUT_DELAY_MS),
    );
    logger.info('meeting reminder timer armed', {
      meetingId: meetingKey,
      occurrenceStart: new Date(scheduledReminder.occurrenceStartMs).toISOString(),
      fireAt: new Date(scheduledReminder.fireAt).toISOString(),
      delayInMilliseconds,
    });
  };

  const scheduleMeeting = (meeting: MeetingSeries): void => {
    const meetingKey = toMeetingIdKey(meeting.qualified_id);
    const nowMs = clock.currentUnixEpochMilliseconds;
    const scheduledReminder = scheduled.get(meetingKey);
    const dueReminder = getDueMeetingReminder(meeting, nowMs, occurrenceStartMs => {
      return hasFiredOccurrence(meetingKey, occurrenceStartMs);
    });

    if (
      !isUndefined(scheduledReminder) &&
      maybe.isJust(dueReminder) &&
      scheduledReminder.occurrenceStartMs === dueReminder.value.occurrenceStart.getTime()
    ) {
      scheduledReminder.meeting = meeting;
      armTimeout(meetingKey);
      return;
    }

    const reminder = getNextSchedulableMeetingReminder(meeting, nowMs, occurrenceStartMs => {
      return hasFiredOccurrence(meetingKey, occurrenceStartMs);
    });

    if (maybe.isNothing(reminder)) {
      if (!isUndefined(scheduledReminder)) {
        clearTimeoutIfScheduled(scheduledReminder);
        scheduled.delete(meetingKey);
      }

      return;
    }

    logger.info('meeting reminder candidate selected', {
      meetingId: meetingKey,
      now: new Date(nowMs).toISOString(),
      occurrenceStart: reminder.value.occurrenceStart.toISOString(),
      fireAt: new Date(reminder.value.fireAt).toISOString(),
    });

    const existing = scheduled.get(meetingKey);

    if (
      !isUndefined(existing) &&
      existing.fireAt === reminder.value.fireAt &&
      existing.occurrenceStartMs === reminder.value.occurrenceStart.getTime()
    ) {
      existing.meeting = meeting;
      armTimeout(meetingKey);
      return;
    }

    if (!isUndefined(existing)) {
      clearTimeoutIfScheduled(existing);
    }

    scheduled.set(meetingKey, {
      timeoutId: undefined,
      fireAt: reminder.value.fireAt,
      occurrenceStartMs: reminder.value.occurrenceStart.getTime(),
      meeting,
    });
    armTimeout(meetingKey);
  };

  const onTimeout = (meetingKey: string): void => {
    const scheduledReminder = scheduled.get(meetingKey);

    if (isUndefined(scheduledReminder)) {
      return;
    }

    logger.info('meeting reminder timer fired', {
      meetingId: meetingKey,
      scheduledFireAt: new Date(scheduledReminder.fireAt).toISOString(),
      actualTime: new Date(clock.currentUnixEpochMilliseconds).toISOString(),
    });

    if (clock.currentUnixEpochMilliseconds < scheduledReminder.fireAt) {
      armTimeout(meetingKey);
      return;
    }

    scheduled.delete(meetingKey);
    firedOccurrenceKeys.add(toFiredOccurrenceKey(meetingKey, scheduledReminder.occurrenceStartMs));

    if (clock.currentUnixEpochMilliseconds < scheduledReminder.occurrenceStartMs) {
      onReminder(toReminderPayload(scheduledReminder.meeting, scheduledReminder.occurrenceStartMs));
    }

    scheduleMeeting(scheduledReminder.meeting);
  };

  const reconcile = (meetingSeries: readonly MeetingSeries[]): void => {
    const nowMs = clock.currentUnixEpochMilliseconds;

    for (const meeting of meetingSeries) {
      const meetingKey = toMeetingIdKey(meeting.qualified_id);
      if (invalidatedMeetingKeys.has(meetingKey)) {
        continue;
      }

      const reminder = getDueMeetingReminder(meeting, nowMs, occurrenceStartMs => {
        return hasFiredOccurrence(meetingKey, occurrenceStartMs);
      });

      if (maybe.isNothing(reminder)) {
        continue;
      }

      const occurrenceStartMs = reminder.value.occurrenceStart.getTime();
      const scheduledReminder = scheduled.get(meetingKey);
      if (isUndefined(scheduledReminder) || scheduledReminder.occurrenceStartMs !== occurrenceStartMs) {
        continue;
      }

      logger.info('meeting reminder recovered after deadline', {
        meetingId: meetingKey,
        occurrenceStart: reminder.value.occurrenceStart.toISOString(),
        fireAt: new Date(reminder.value.fireAt).toISOString(),
        recoveredAt: new Date(nowMs).toISOString(),
      });
      unschedule(meetingKey);
      firedOccurrenceKeys.add(toFiredOccurrenceKey(meetingKey, occurrenceStartMs));
      onReminder(toReminderPayload(meeting, occurrenceStartMs));
      scheduleMeeting(meeting);
    }
  };

  return {
    sync: meetingSeries => {
      const nextMeetingKeys = new Set(
        meetingSeries.map(meeting => {
          return toMeetingIdKey(meeting.qualified_id);
        }),
      );

      for (const meetingKey of invalidatedMeetingKeys) {
        if (!nextMeetingKeys.has(meetingKey)) {
          invalidatedMeetingKeys.delete(meetingKey);
        }
      }

      for (const meetingKey of scheduled.keys()) {
        if (!nextMeetingKeys.has(meetingKey)) {
          unschedule(meetingKey);
        }
      }

      for (const meeting of meetingSeries) {
        if (invalidatedMeetingKeys.has(toMeetingIdKey(meeting.qualified_id))) {
          continue;
        }

        scheduleMeeting(meeting);
      }
    },
    reconcile,
    invalidate: meetingId => {
      const meetingKey = toMeetingIdKey(meetingId);
      invalidatedMeetingKeys.add(meetingKey);
      unschedule(meetingKey);
    },
    stop: () => {
      for (const scheduledReminder of scheduled.values()) {
        clearTimeoutIfScheduled(scheduledReminder);
      }

      scheduled.clear();
      firedOccurrenceKeys.clear();
      invalidatedMeetingKeys.clear();
    },
  };
};
