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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {stringifyQualifiedId} from '../../../../../core/util/qualifiedIdUtil';
import type {ConversationRepository} from '../../../../../repositories/conversation/conversationRepository';
import type {Conversation} from '../../../../../repositories/entity/conversation';
import type {User} from '../../../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../../../util/qualifiedId';
import {Avatar, AVATAR_SIZE} from '../../../../avatar/avatar';
import type {FilterItem} from '../filterPopover/filterPopover';

export const getCreatedByFilterId = (user: User): string => {
  return stringifyQualifiedId(user.qualifiedId);
};

const sortConversationsByRecentFirst = (conversations: Conversation[]): Conversation[] => {
  return conversations.toSorted((conversationA, conversationB) => {
    return conversationB.last_event_timestamp() - conversationA.last_event_timestamp();
  });
};

export const getDriveEnabledParticipants = (conversationRepository: ConversationRepository): User[] => {
  const participants: User[] = [];

  sortConversationsByRecentFirst(conversationRepository.getAllCellEnabledGroupConversations()).forEach(conversation => {
    conversation.allUserEntities().forEach(user => {
      if (!user.isAvailable() || user.isService) {
        return;
      }

      const alreadyAdded = participants.some(participant => {
        return matchQualifiedIds(participant.qualifiedId, user.qualifiedId);
      });

      if (!alreadyAdded) {
        participants.push(user);
      }
    });
  });

  return participants;
};

export const useDriveEnabledParticipantFilterItems = ({
  fireAndForgetInvoker,
  conversationRepository,
}: {
  fireAndForgetInvoker: FireAndForgetInvoker;
  conversationRepository: ConversationRepository;
}): FilterItem[] => {
  return getDriveEnabledParticipants(conversationRepository).map(user => {
    return {
      id: getCreatedByFilterId(user),
      label: user.name(),
      subLabel: user.handle,
      startContent: (
        <Avatar participant={user} avatarSize={AVATAR_SIZE.SMALL} fireAndForgetInvoker={fireAndForgetInvoker} />
      ),
    };
  });
};
