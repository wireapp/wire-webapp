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

import {isNullOrUndefined} from '@sindresorhus/is';

import {wrapperStyles} from './meetingParticipants.styles';
import {useMeetingConversation} from './useMeetingConversation';
import {useMeetingParticipants} from './useMeetingParticipants';

import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';
import {useApplicationContext} from '../../../../../../page/rootProvider';
import type {Conversation} from '../../../../../../repositories/entity/conversation';
import type {User} from '../../../../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../../../../util/qualifiedId';
import {Avatar, AVATAR_SIZE, StackedAvatars} from '../../../../../avatar';
import {getEmailInviteesForDisplay} from '../../../../meetingInvitees/meetingEmailInvitees';
import {inviteeItemStyles, inviteeTagStyles} from '../../../../meetingInvitees/meetingInvitees.styles';
import {MeetingInviteesPopover} from '../../../../meetingInvitees/meetingInviteesPopover';

interface MeetingParticipantsProps {
  qualifiedConversation: QualifiedId;
  qualifiedCreator: QualifiedId;
  invitedEmails?: readonly string[];
  isOngoing?: boolean;
}

interface MeetingParticipantsContentProps {
  conversation: Conversation;
  qualifiedCreator: QualifiedId;
  invitedEmails: readonly string[];
  isOngoing: boolean;
}

const MeetingParticipantsContent: FunctionComponent<MeetingParticipantsContentProps> = ({
  conversation,
  qualifiedCreator,
  invitedEmails,
  isOngoing,
}: MeetingParticipantsContentProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const emailInvitees = getEmailInviteesForDisplay(invitedEmails);
  const participants = useMeetingParticipants(conversation, qualifiedCreator);
  const avatarRingColor = isOngoing ? 'var(--accent-color-highlight)' : 'var(--text-input-background)';
  const isOrganizer = (participant: User): boolean => {
    return matchQualifiedIds(participant.qualifiedId, qualifiedCreator);
  };
  const getParticipantLabel = (participant: User, name: string): string => {
    return isOrganizer(participant)
      ? translate(
          'meetings.participant.nameWithOrganizer',
          {name, organizer: translate('meetings.participant.organizer')},
          undefined,
          true,
        )
      : name;
  };

  if (participants.length === 0) {
    return null;
  }

  return (
    <div css={wrapperStyles} data-uie-name="meeting-participants">
      <MeetingInviteesPopover
        title={translate('meetings.prep.inviteesTitle', {count: participants.length})}
        closeLabel={translate('meetings.prep.closeInvitees')}
        emailSection={
          emailInvitees.length > 0
            ? {
                title: translate('meetings.prep.emailInviteesTitle', {count: emailInvitees.length}),
                emails: emailInvitees,
              }
            : undefined
        }
        trigger={
          <StackedAvatars
            participants={participants}
            fireAndForgetInvoker={fireAndForgetInvoker}
            getParticipantLabel={getParticipantLabel}
            avatarRingColor={avatarRingColor}
            dataUieName="meeting-participants-avatars"
          />
        }
      >
        {participants.map(participant => {
          return (
            <li key={`${participant.qualifiedId.id}@${participant.qualifiedId.domain}`} css={inviteeItemStyles}>
              <Avatar
                participant={participant}
                avatarSize={AVATAR_SIZE.X_SMALL}
                fireAndForgetInvoker={fireAndForgetInvoker}
                hideAvailabilityStatus
              />
              <span>{participant.name()}</span>
              {isOrganizer(participant) && (
                <span css={inviteeTagStyles}>{translate('meetings.participant.organizer')}</span>
              )}
            </li>
          );
        })}
      </MeetingInviteesPopover>
    </div>
  );
};

export const MeetingParticipants: FunctionComponent<MeetingParticipantsProps> = ({
  qualifiedConversation,
  qualifiedCreator,
  invitedEmails = [],
  isOngoing = false,
}: MeetingParticipantsProps) => {
  const conversation = useMeetingConversation(qualifiedConversation);

  if (isNullOrUndefined(conversation)) {
    return null;
  }

  return (
    <MeetingParticipantsContent
      conversation={conversation}
      qualifiedCreator={qualifiedCreator}
      invitedEmails={invitedEmails}
      isOngoing={isOngoing}
    />
  );
};
