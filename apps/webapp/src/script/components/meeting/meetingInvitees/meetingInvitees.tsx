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

import {type ReactElement} from 'react';

import {type Maybe} from 'true-myth';

import {getEmailInviteesForDisplay} from './meetingEmailInvitees';
import {inviteeItemStyles, inviteeTagStyles} from './meetingInvitees.styles';
import {MeetingInviteesPopover} from './meetingInviteesPopover';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {useApplicationContext} from '../../../page/rootProvider';
import type {User} from '../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import {Avatar, AVATAR_SIZE} from '../../avatar/avatar';
import {StackedAvatars} from '../../avatar/stackedAvatars/stackedAvatars';

interface MeetingInviteesProps {
  readonly invitees: readonly User[];
  readonly invitedEmails?: readonly string[];
  readonly organizerId: Maybe<QualifiedId>;
  readonly avatarRingColor?: string;
}

export const MeetingInvitees = ({
  invitees,
  invitedEmails = [],
  organizerId,
  avatarRingColor,
}: MeetingInviteesProps): ReactElement => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const emailInvitees = getEmailInviteesForDisplay(invitedEmails);

  const isOrganizer = (invitee: User): boolean => {
    return organizerId.mapOr(false, id => {
      return matchQualifiedIds(invitee.qualifiedId, id);
    });
  };

  const getParticipantLabel = (participant: User, name: string): string => {
    return isOrganizer(participant)
      ? translate(
          'meetings.participant.nameWithOrganizer',
          {
            name,
            organizer: translate('meetings.participant.organizer'),
          },
          undefined,
          true,
        )
      : name;
  };

  const title = translate('meetings.prep.inviteesTitle', {count: invitees.length});

  return (
    <MeetingInviteesPopover
      title={title}
      closeLabel={translate('meetings.prep.closeInvitees')}
      emailSection={
        emailInvitees.length > 0
          ? {title: translate('meetings.prep.emailInviteesTitle', {count: emailInvitees.length}), emails: emailInvitees}
          : undefined
      }
      trigger={
        <StackedAvatars
          participants={[...invitees]}
          fireAndForgetInvoker={fireAndForgetInvoker}
          getParticipantLabel={getParticipantLabel}
          avatarRingColor={avatarRingColor}
          dataUieName="meeting-participants-avatars"
        />
      }
    >
      {invitees.map(invitee => {
        return (
          <li key={`${invitee.qualifiedId.id}@${invitee.qualifiedId.domain}`} css={inviteeItemStyles}>
            <Avatar
              participant={invitee}
              avatarSize={AVATAR_SIZE.X_SMALL}
              fireAndForgetInvoker={fireAndForgetInvoker}
              hideAvailabilityStatus
            />
            <span>{invitee.name()}</span>
            {isOrganizer(invitee) && <span css={inviteeTagStyles}>{translate('meetings.participant.organizer')}</span>}
          </li>
        );
      })}
    </MeetingInviteesPopover>
  );
};
