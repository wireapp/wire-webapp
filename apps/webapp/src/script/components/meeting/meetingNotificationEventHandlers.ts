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

import {type AddNotificationInput, MeetingNotificationKind} from './meetingNotificationStore/meetingNotificationStore';
import {getMeetingInstanceAt} from './selectors/getMeetingInstancesInRange';
import type {MeetingSeries} from './types/meetingSeries';
import {toMeetingIdKey} from './utils/toMeetingIdKey';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {matchQualifiedIds} from '../../util/qualifiedId';

type MeetingNotificationLogger = {
  warn: (message: string, context?: unknown) => void;
};

export const staleMeetingNotificationKinds = [
  MeetingNotificationKind.UPDATE,
  MeetingNotificationKind.INVITE,
  MeetingNotificationKind.ONGOING,
  MeetingNotificationKind.REMINDER,
] as const;

export type MeetingNotificationEventHandlersDependencies = {
  getMeetingSeries: () => readonly MeetingSeries[];
  clock: Clock;
  addNotification: (input: AddNotificationInput) => void;
  dismissNotificationsForMeeting: (meetingId: QualifiedId, kinds?: readonly MeetingNotificationKind[]) => void;
  logger: MeetingNotificationLogger;
};

export type MeetingCancellationOptions = {
  notify?: boolean;
};

export type MeetingNotificationEventHandlers = {
  notifyMeetingChange: (meeting: MeetingSeries) => void;
  notifyUpdate: (meeting: MeetingSeries) => void;
  onMeetingCancelled: (meetingId: QualifiedId, options?: MeetingCancellationOptions) => void;
  /** Retries notifications that couldn't be sent because the meeting wasn't in the store yet. */
  retryPendingNotifications: () => void;
};

export const createMeetingNotificationEventHandlers = ({
  getMeetingSeries,
  clock,
  addNotification,
  dismissNotificationsForMeeting,
  logger,
}: MeetingNotificationEventHandlersDependencies): MeetingNotificationEventHandlers => {
  const getMeeting = (meetingId: QualifiedId): MeetingSeries | undefined => {
    return getMeetingSeries().find(meeting => {
      return matchQualifiedIds(meeting.qualified_id, meetingId);
    });
  };

  // Only deleted events can fire before the meeting store has synced.
  const pending = new Map<string, QualifiedId>();
  const notifiedMeetings = new Set<string>();
  const cancelledMeetings = new Set<string>();

  const notifyForMeeting = (kind: MeetingNotificationKind, meeting: MeetingSeries): void => {
    const notificationBase = {
      meetingTitle: meeting.title,
      meetingStartTime: meeting.series_start_date,
      qualifiedId: meeting.qualified_id,
      qualifiedConversationId: meeting.qualified_conversation,
    };

    addNotification({...notificationBase, kind, qualifiedCreator: meeting.qualified_creator});
  };

  const dismissStaleNotificationsForMeeting = (meetingId: QualifiedId): void => {
    dismissNotificationsForMeeting(meetingId, staleMeetingNotificationKinds);
  };

  const addCancellationNotificationForMeeting = (meetingId: QualifiedId): void => {
    const meetingKey = toMeetingIdKey(meetingId);
    const meeting = getMeeting(meetingId);
    if (isUndefined(meeting)) {
      logger.warn('meeting notification pending because the meeting is not in the store yet', {
        kind: MeetingNotificationKind.CANCELLED,
        meetingId,
      });
      pending.set(meetingKey, meetingId);
      return;
    }

    cancelledMeetings.add(meetingKey);
    pending.delete(meetingKey);
    notifyForMeeting(MeetingNotificationKind.CANCELLED, meeting);
  };

  const notifyMeetingCancellation = (
    meetingId: QualifiedId,
    {notify = true}: MeetingCancellationOptions = {},
  ): void => {
    const meetingKey = toMeetingIdKey(meetingId);

    notifiedMeetings.delete(meetingKey);

    if (cancelledMeetings.has(meetingKey)) {
      pending.delete(meetingKey);
      return;
    }

    dismissStaleNotificationsForMeeting(meetingId);
    dismissNotificationsForMeeting(meetingId, [MeetingNotificationKind.CANCELLED]);

    if (!notify) {
      cancelledMeetings.add(meetingKey);
      pending.delete(meetingKey);
      return;
    }

    addCancellationNotificationForMeeting(meetingId);
  };

  const retryPendingNotifications = (): void => {
    for (const [key, meetingId] of pending) {
      const meeting = getMeeting(meetingId);
      if (isUndefined(meeting)) {
        continue;
      }

      notifyMeetingCancellation(meetingId);
      pending.delete(key);
    }
  };

  return {
    notifyMeetingChange: meeting => {
      const meetingKey = toMeetingIdKey(meeting.qualified_id);
      const now = clock.currentUnixEpochMilliseconds;
      const hasInvalidDates =
        Number.isNaN(Date.parse(meeting.series_start_date)) || Number.isNaN(Date.parse(meeting.series_end_date));

      if (hasInvalidDates) {
        logger.warn('meeting notification received with invalid meeting dates', {
          meetingId: meeting.qualified_id,
          meetingStartTime: meeting.series_start_date,
          meetingEndTime: meeting.series_end_date,
        });
        return;
      }

      let kind: MeetingNotificationKind = MeetingNotificationKind.INVITE;
      if (meeting.type === 'immediate' && !isUndefined(getMeetingInstanceAt(meeting, new Date(now)))) {
        kind = MeetingNotificationKind.ONGOING;
      } else if (notifiedMeetings.has(meetingKey)) {
        kind = MeetingNotificationKind.UPDATE;
      }
      notifiedMeetings.add(meetingKey);
      notifyForMeeting(kind, meeting);
    },
    notifyUpdate: meeting => {
      return notifyForMeeting(MeetingNotificationKind.UPDATE, meeting);
    },
    onMeetingCancelled: (meetingId, options) => {
      notifyMeetingCancellation(meetingId, options);
    },
    retryPendingNotifications,
  };
};
