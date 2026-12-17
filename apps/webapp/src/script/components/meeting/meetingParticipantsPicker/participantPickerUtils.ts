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

import type {Conversation} from '../../../repositories/entity/conversation';
import type {User} from '../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../util/qualifiedId';

export const getConversationKey = (conversation: Conversation): string => {
  return `${conversation.qualifiedId.domain}-${conversation.qualifiedId.id}`;
};

export const isAllowedMeetingParticipant = (user: User): boolean => {
  return !user.isService && !user.isGuest() && !user.isTemporaryGuest();
};

export const searchUsersByQuery = (users: User[], query: string): User[] => {
  const normalizedQuery = query.trim().toLowerCase();

  if (normalizedQuery === '') {
    return users;
  }

  return users.filter(user => {
    const name = user.name().toLowerCase();
    const handle = user.username().toLowerCase();

    return name.includes(normalizedQuery) || handle.includes(normalizedQuery);
  });
};

export const toggleUserInSelection = (selectedUsers: User[], user: User): User[] => {
  const isSelected = selectedUsers.some(selectedUser => {
    return selectedUser.id === user.id;
  });

  if (isSelected) {
    return selectedUsers.filter(selectedUser => {
      return selectedUser.id !== user.id;
    });
  }

  return [...selectedUsers, user];
};

export const mergeUsersIntoSelection = (selectedUsers: User[], importedUsers: User[]): User[] => {
  const mergedUsers = [...selectedUsers];

  for (const user of importedUsers) {
    if (
      !mergedUsers.some(selectedUser => {
        return matchQualifiedIds(selectedUser.qualifiedId, user.qualifiedId);
      })
    ) {
      mergedUsers.push(user);
    }
  }

  return mergedUsers;
};

export const mergeConversationUsersIntoSelection = (selectedUsers: User[], conversation: Conversation): User[] => {
  return mergeUsersIntoSelection(
    selectedUsers,
    conversation.participating_user_ets().filter(isAllowedMeetingParticipant),
  );
};
