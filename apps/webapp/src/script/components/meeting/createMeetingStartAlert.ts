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

import {Maybe, maybe, result} from 'true-myth';

import type {MeetingStartEvent} from './createMeetingStartScheduler';
import {type MeetingNotification, MeetingNotificationKind} from './meetingNotificationStore/meetingNotificationStore';
import {type CallSnapshot, isSelfInAnyCall, isSelfInMeetingCall} from './meetingPrep/isMeetingCallInProgress';
import type {MeetingInstance} from './types/meetingInstance';
import {toMeetingIdKey} from './utils/toMeetingIdKey';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {
  SystemNotificationApi,
  SystemNotificationHandle,
  SystemNotificationPermission,
} from '../../notification/systemNotificationTypes';
import type {Translate} from '../../util/localizerUtil/translationTypes';

/** Volume of the start sound while the self user is in another call, so it does not cover that call. */
export const meetingStartSoundVolumeInCall = 0.5;

interface MeetingStartAlertLogger {
  readonly info: (message: string, context?: unknown) => void;
  readonly warn: (message: string, context?: unknown) => void;
}

export interface CreateMeetingStartAlertDependencies {
  readonly notificationApi: SystemNotificationApi;
  /** Plays the meeting start sound once, at a volume from 0 to 1, as the Sound alerts setting allows. */
  readonly playSound: (volume: number) => void;
  readonly stopSound: () => void;
  readonly isAway: () => boolean;
  readonly isSelf: (userId: QualifiedId) => boolean;
  readonly getCalls: () => readonly CallSnapshot[];
  readonly openMeetingPrep: (meetingInstance: MeetingInstance) => void;
  readonly formatMeetingTime: (meetingStartTime: string) => string;
  readonly translate: Translate;
  readonly logger: MeetingStartAlertLogger;
}

export interface MeetingStartAlert {
  readonly onStart: (event: MeetingStartEvent) => void;
  readonly onEnd: (meetingInstance: MeetingInstance) => void;
  /** Stops the sound once the self user joins the call of the meeting it plays for. */
  readonly onCallsChanged: (calls: readonly CallSnapshot[]) => void;
  /** Stops the sound once the Ongoing card of the meeting it plays for goes away: Join, Dismiss or Dismiss all. */
  readonly onNotificationsChanged: (
    notifications: readonly MeetingNotification[],
    previousNotifications: readonly MeetingNotification[],
  ) => void;
  readonly stop: () => void;
}

const grantedPermission: SystemNotificationPermission = 'granted';

const toMeetingStartNotificationTag = (meetingInstance: MeetingInstance): string => {
  return `meeting-start:${toMeetingIdKey(meetingInstance.meetingSeries.qualified_id)}:${meetingInstance.start.toISOString()}`;
};

const hasOngoingCard = (notifications: readonly MeetingNotification[], meetingInstance: MeetingInstance): boolean => {
  return notifications.some(notification => {
    return (
      notification.kind === MeetingNotificationKind.ONGOING &&
      toMeetingIdKey(notification.qualifiedId) === toMeetingIdKey(meetingInstance.meetingSeries.qualified_id)
    );
  });
};

/** Plays the start sound and shows a silent OS notification when a meeting starts on time. */
export const createMeetingStartAlert = ({
  notificationApi,
  playSound,
  stopSound,
  isAway,
  isSelf,
  getCalls,
  openMeetingPrep,
  formatMeetingTime,
  translate,
  logger,
}: CreateMeetingStartAlertDependencies): MeetingStartAlert => {
  const openNotifications = new Map<string, SystemNotificationHandle>();
  let soundingMeeting: Maybe<MeetingInstance> = Maybe.nothing();

  const stopSoundFor = (isDone: (meetingInstance: MeetingInstance) => boolean): void => {
    if (maybe.isJust(soundingMeeting) && isDone(soundingMeeting.value)) {
      soundingMeeting = Maybe.nothing();
      stopSound();
    }
  };

  const close = (tag: string): void => {
    const openNotification = Maybe.of(openNotifications.get(tag));

    if (maybe.isNothing(openNotification)) {
      return;
    }

    const closeAttempt = openNotification.value.close();

    if (result.isErr(closeAttempt)) {
      logger.warn('failed to close meeting start OS notification', {
        error: closeAttempt.error.kind,
        cause: closeAttempt.error.cause,
        tag,
      });
      return;
    }

    openNotifications.delete(tag);
  };

  const showNotification = (meetingInstance: MeetingInstance): void => {
    if (!notificationApi.isSupported() || notificationApi.getPermission() !== grantedPermission) {
      logger.info('skipping meeting start OS notification without notification permission');
      return;
    }

    const tag = toMeetingStartNotificationTag(meetingInstance);
    const shownNotification = notificationApi.show({
      title: meetingInstance.meetingSeries.title,
      body: translate('meetings.meetingStatus.startedAt', {
        time: formatMeetingTime(meetingInstance.start.toISOString()),
      }),
      tag,
      silent: true,
      requireInteraction: true,
      onClick: () => {
        openMeetingPrep(meetingInstance);
        close(tag);
      },
      onClose: () => {
        openNotifications.delete(tag);
      },
    });

    if (result.isErr(shownNotification)) {
      logger.warn('failed to present meeting start OS notification', {
        error: shownNotification.error.kind,
        cause: shownNotification.error.cause,
        tag,
      });
      return;
    }

    openNotifications.set(tag, shownNotification.value);
  };

  return {
    onStart: ({meetingInstance, isCatchUp}) => {
      const {meetingSeries} = meetingInstance;
      const calls = getCalls();
      // Starting a Meet Now is the creator's own action; its invitees hear it like any other start.
      const isOwnMeetNow = meetingSeries.type === 'immediate' && isSelf(meetingSeries.qualified_creator);
      const isSkipped =
        isCatchUp || isOwnMeetNow || isAway() || isSelfInMeetingCall(calls, meetingSeries.qualified_conversation);

      if (isSkipped) {
        logger.info('skipping meeting start alert', {meetingId: meetingSeries.qualified_id.id, isCatchUp});
        return;
      }

      const volume = isSelfInAnyCall(calls) ? meetingStartSoundVolumeInCall : 1;

      logger.info('meeting start alert presented', {meetingId: meetingSeries.qualified_id.id, volume});
      soundingMeeting = Maybe.just(meetingInstance);
      playSound(volume);
      showNotification(meetingInstance);
    },
    onEnd: meetingInstance => {
      close(toMeetingStartNotificationTag(meetingInstance));
    },
    onCallsChanged: calls => {
      stopSoundFor(meetingInstance => {
        return isSelfInMeetingCall(calls, meetingInstance.meetingSeries.qualified_conversation);
      });
    },
    onNotificationsChanged: (notifications, previousNotifications) => {
      stopSoundFor(meetingInstance => {
        return (
          hasOngoingCard(previousNotifications, meetingInstance) && !hasOngoingCard(notifications, meetingInstance)
        );
      });
    },
    stop: () => {
      soundingMeeting = Maybe.nothing();
      for (const tag of [...openNotifications.keys()]) {
        close(tag);
      }
    },
  };
};
