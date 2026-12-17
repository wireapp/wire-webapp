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

import {useEffect, type FunctionComponent} from 'react';

import type {JSX} from '@emotion/react/jsx-runtime';
import {isNonEmptyString} from '@sindresorhus/is';
import {match, P} from 'ts-pattern';
import {container} from 'tsyringe';

import {
  meetingNotificationCardActionsStyles,
  meetingNotificationCardActionStyles,
  meetingNotificationCardContainerStyles,
  meetingNotificationCardJoinIconStyles,
  meetingNotificationCardMetadataStyles,
  meetingNotificationCardOngoingTimeStyles,
  meetingNotificationCardTitleStyles,
  meetingNotificationViewBtnStyles,
} from './meetingNotificationCard.styles';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {useApplicationContext} from '../../../page/rootProvider';
import {UserState} from '../../../repositories/user/userState';
import {navigate} from '../../../router/router';
import {CalendarIcon} from '../../../uiKit/dataDisplay/icon/calendarIcon';
import {CallIcon} from '../../../uiKit/dataDisplay/icon/callIcon';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import type {Translate, TranslationKey} from '../../../util/localizerUtil/translationTypes';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import {formatLocale, formatTimeShort} from '../../../util/timeUtil';
import {type MeetingNotification, MeetingNotificationKind} from '../meetingNotificationStore/meetingNotificationStore';
import {useMeetingPrepModal} from '../meetingPrep/useMeetingPrepModal';
import {useJoinMeetingCall} from '../useJoinMeetingCall';

type MeetingNotificationCardProps = MeetingNotification & {
  onDismiss: () => void;
  onCallJoined?: () => void;
};

type MeetingNotificationJoinButtonProps = {
  meetingTitle: string;
  meetingStartTime: string;
  qualifiedId: QualifiedId;
  qualifiedConversationId: QualifiedId;
  onDismiss: () => void;
  onCallJoined?: () => void;
};

const MeetingNotificationJoinButton: FunctionComponent<MeetingNotificationJoinButtonProps> = ({
  meetingTitle,
  meetingStartTime,
  qualifiedId,
  qualifiedConversationId,
  onDismiss,
  onCallJoined,
}: MeetingNotificationJoinButtonProps) => {
  const {translate} = useApplicationContext();
  const {isJoinDisabled, isCallActive, isCallConnecting, isJoining} = useJoinMeetingCall(qualifiedConversationId);

  useEffect(() => {
    if (isCallActive) {
      (onCallJoined ?? onDismiss)();
    }
  }, [isCallActive, onCallJoined, onDismiss]);

  return (
    <Button
      variant={ButtonVariant.PRIMARY}
      css={meetingNotificationCardActionStyles}
      type="button"
      onClick={() => {
        useMeetingPrepModal.getState().open({
          meetingTitle,
          meetingStartTime,
          qualifiedMeetingId: qualifiedId,
          qualifiedConversationId,
        });
      }}
      disabled={isJoinDisabled}
      showLoading={isJoining || isCallConnecting}
      aria-label={translate('callJoin')}
      data-uie-name="join-meeting-call"
    >
      <CallIcon aria-hidden="true" css={meetingNotificationCardJoinIconStyles} />
      {translate('callJoin')}
    </Button>
  );
};

const notificationLabels = {
  [MeetingNotificationKind.INVITE]: 'meetings.notifications.invitation',
  [MeetingNotificationKind.UPDATE]: 'meetings.notifications.update',
  [MeetingNotificationKind.CANCELLED]: 'meetings.notifications.canceled',
  [MeetingNotificationKind.ONGOING]: 'meetings.notifications.ongoing',
  [MeetingNotificationKind.REMINDER]: 'meetings.notifications.reminder',
} as const satisfies Record<MeetingNotificationKind, TranslationKey>;

const getOrganizer = (qualifiedCreator: QualifiedId): string => {
  return (
    container
      .resolve(UserState)
      .users()
      .find(user => {
        return matchQualifiedIds(user.qualifiedId, qualifiedCreator);
      })
      ?.name() ?? qualifiedCreator.id
  );
};

const getMeetingTime = (meetingStartTime: string): string => {
  return formatLocale(meetingStartTime, 'PP, p');
};

const MeetingNotificationOrganizerAndTimeMetadata: FunctionComponent<{
  qualifiedCreator: QualifiedId;
  meetingStartTime: string;
  translate: Translate;
}> = ({
  qualifiedCreator,
  meetingStartTime,
  translate,
}: {
  qualifiedCreator: QualifiedId;
  meetingStartTime: string;
  translate: Translate;
}) => {
  const organizer = getOrganizer(qualifiedCreator);
  const meetingTime = getMeetingTime(meetingStartTime);

  return (
    <>
      {translate('meetings.notifications.by', {organizer}, undefined, true)}
      {isNonEmptyString(organizer) && isNonEmptyString(meetingTime) ? <span aria-hidden="true"> • </span> : ''}
      {meetingTime}
    </>
  );
};

const MeetingNotificationMetadata: FunctionComponent<{
  notification: MeetingNotification;
  translate: Translate;
}> = ({notification, translate}: {notification: MeetingNotification; translate: Translate}) => {
  return match(notification)
    .with(
      {
        kind: P.union(
          MeetingNotificationKind.INVITE,
          MeetingNotificationKind.UPDATE,
          MeetingNotificationKind.CANCELLED,
        ),
      },
      ({qualifiedCreator, meetingStartTime}) => {
        return (
          <MeetingNotificationOrganizerAndTimeMetadata
            qualifiedCreator={qualifiedCreator}
            meetingStartTime={meetingStartTime}
            translate={translate}
          />
        );
      },
    )
    .with({kind: MeetingNotificationKind.ONGOING}, ({qualifiedCreator, meetingStartTime}) => {
      const organizer = getOrganizer(qualifiedCreator);
      const meetingTime = formatTimeShort(meetingStartTime);

      return (
        <>
          {translate('meetings.notifications.by', {organizer}, undefined, true)}
          {isNonEmptyString(organizer) ? <span aria-hidden="true"> • </span> : organizer}
          <span css={meetingNotificationCardOngoingTimeStyles}>
            {translate('meetings.meetingStatus.startedAt', {time: meetingTime})}
          </span>
        </>
      );
    })
    .with({kind: MeetingNotificationKind.REMINDER}, ({qualifiedCreator, meetingStartTime}) => {
      const organizer = getOrganizer(qualifiedCreator);
      const meetingTime = formatTimeShort(meetingStartTime);

      return (
        <>
          {translate('meetings.notifications.by', {organizer}, undefined, true)}
          {isNonEmptyString(organizer) ? <span aria-hidden="true"> • </span> : organizer}
          {translate('meetings.notifications.startsAt', {time: meetingTime})}
        </>
      );
    })
    .exhaustive();
};

export const MeetingNotificationCard: FunctionComponent<MeetingNotificationCardProps> = (
  notification: MeetingNotificationCardProps,
) => {
  const {translate} = useApplicationContext();
  const {kind, meetingTitle, id, onDismiss} = notification;
  const primaryAction = (): JSX.Element | null => {
    if (kind === MeetingNotificationKind.CANCELLED) {
      return null;
    }

    if (kind === MeetingNotificationKind.ONGOING) {
      return (
        <MeetingNotificationJoinButton
          meetingTitle={notification.meetingTitle}
          meetingStartTime={notification.meetingStartTime}
          qualifiedId={notification.qualifiedId}
          qualifiedConversationId={notification.qualifiedConversationId}
          onDismiss={onDismiss}
          onCallJoined={notification.onCallJoined}
        />
      );
    }

    return (
      <Button
        variant={ButtonVariant.PRIMARY}
        css={meetingNotificationCardActionStyles}
        type="button"
        onClick={() => {
          onDismiss();
          navigate('/meetings');
        }}
        aria-label={translate('meetings.notifications.view')}
      >
        <CalendarIcon css={meetingNotificationViewBtnStyles} aria-hidden="true" />
        {translate('meetings.notifications.view')}
      </Button>
    );
  };

  return (
    <div css={meetingNotificationCardContainerStyles} role="listitem" data-uie-name={`meeting-notification-card-${id}`}>
      <div css={meetingNotificationCardTitleStyles}>
        {translate(
          'meetings.notifications.title',
          {label: translate(notificationLabels[kind]), meetingTitle},
          undefined,
          true,
        )}
      </div>
      <div css={meetingNotificationCardMetadataStyles}>
        <MeetingNotificationMetadata notification={notification} translate={translate} />
      </div>
      <div css={meetingNotificationCardActionsStyles}>
        <Button
          variant={ButtonVariant.TERTIARY}
          css={meetingNotificationCardActionStyles}
          type="button"
          onClick={event => {
            event.stopPropagation();
            onDismiss();
          }}
          aria-label={translate('meetings.notifications.dismiss')}
        >
          {translate('meetings.notifications.dismiss')}
        </Button>
        {primaryAction()}
      </div>
    </div>
  );
};
