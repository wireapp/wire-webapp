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

import {type FunctionComponent, MouseEvent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';

import {getMeetingActionEntries} from './getMeetingActionEntries';
import {iconContainerStyle, iconStyles} from './meetingAction.styles';

import {useApplicationContext, useMainViewModel} from '../../../../../../page/rootProvider';
import type {User} from '../../../../../../repositories/entity/user/user';
import {showContextMenu} from '../../../../../../ui/contextMenu';
import {MoreIcon} from '../../../../../../uiKit/dataDisplay/icon/moreIcon';
import {IconButton} from '../../../../../../uiKit/inputs/iconButton/iconButton';
import {useMeetingsPremiumFeatureFlag} from '../../../../../../util/useMeetingsPremiumFeatureFlag';
import {showMeetingLinkConfirmation} from '../../../../meetingLink/meetingLinkConfirmation';
import {openRotateMeetingLink} from '../../../../rotateMeetingLinkModal/rotateMeetingLinkController';
import type {MeetingInstance} from '../../../../types/meetingInstance';
import {useDeleteMeeting} from '../../../../useDeleteMeeting';
import {useEditMeeting} from '../../../../useEditMeeting';
import {canDeleteMeetingForAll, canDeleteMeetingForMe} from '../../../../utils/canDeleteMeeting';
import {canEditMeeting, canRotateMeetingLink} from '../../../../utils/canEditMeeting';

interface MeetingActionProps {
  meetingInstance: MeetingInstance;
  selfUser: User | undefined;
  canManageMeetings: boolean;
  joinMeeting: () => void;
  isJoinDisabled: boolean;
}

export const MeetingAction: FunctionComponent<MeetingActionProps> = ({
  meetingInstance,
  selfUser,
  canManageMeetings,
  joinMeeting,
  isJoinDisabled,
}: MeetingActionProps) => {
  const {translate, clock, fireAndForgetInvoker} = useApplicationContext();
  const isMeetingsPremiumEnabled = useMeetingsPremiumFeatureFlag();
  const {content: contentViewModel} = useMainViewModel();
  const {editMeeting} = useEditMeeting();
  const {openDeleteMeetingModal} = useDeleteMeeting();

  const handleActionButton = (event: MouseEvent<HTMLElement>): void => {
    if (selfUser === undefined) {
      return;
    }

    const nowMilliseconds = clock.currentUnixEpochMilliseconds;

    showContextMenu({
      event,
      entries: getMeetingActionEntries({
        meetingInstance,
        selfUser,
        canManageMeetings,
        isMeetingsPremiumEnabled,
        nowMilliseconds,
        translate,
        onJoin: joinMeeting,
        isJoinDisabled,
        onEdit: () => {
          if (canEditMeeting(meetingInstance, selfUser, clock.currentUnixEpochMilliseconds)) {
            fireAndForgetInvoker.fireAndForget(() => {
              return editMeeting(meetingInstance);
            });
          }
        },
        meetingLink: meetingInstance.meetingSeries.link,
        onShowMeetingLink: () => {
          const meetingLink = meetingInstance.meetingSeries.link;
          if (!isNullOrUndefined(meetingLink)) {
            showMeetingLinkConfirmation({
              link: meetingLink,
              hasPassword: meetingInstance.meetingSeries.has_password,
              translate,
            });
          }
        },
        onOpenChat: () => {
          fireAndForgetInvoker.fireAndForget(() => {
            return contentViewModel.showMeetingConversation(meetingInstance.meetingSeries.qualified_conversation);
          });
        },
        onRotateMeetingLink: () => {
          if (canRotateMeetingLink(meetingInstance, selfUser, clock.currentUnixEpochMilliseconds)) {
            openRotateMeetingLink(meetingInstance.meetingSeries.qualified_id);
          }
        },
        onDeleteForAll: () => {
          if (canDeleteMeetingForAll(meetingInstance, selfUser)) {
            openDeleteMeetingModal(meetingInstance, 'forAll', selfUser);
          }
        },
        onDeleteForMe: () => {
          if (canDeleteMeetingForMe(meetingInstance, selfUser)) {
            openDeleteMeetingModal(meetingInstance, 'forMe', selfUser);
          }
        },
      }),
      identifier: 'message-options-menu',
    });
  };

  return (
    <IconButton css={iconContainerStyle} onClick={handleActionButton}>
      <MoreIcon width={16} height={16} css={iconStyles} />
    </IconButton>
  );
};
