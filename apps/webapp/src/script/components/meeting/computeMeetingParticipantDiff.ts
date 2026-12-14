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

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import {User} from '../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../util/qualifiedId';

export const computeParticipantDiff = (
  originalUsers: User[],
  selectedUsers: User[],
): {usersToAdd: User[]; userIdsToRemove: QualifiedId[]} => {
  const usersToAdd = selectedUsers.filter(selectedUser => {
    return !originalUsers.some(originalUser => {
      return matchQualifiedIds(originalUser.qualifiedId, selectedUser.qualifiedId);
    });
  });

  const userIdsToRemove = originalUsers
    .filter(originalUser => {
      return !selectedUsers.some(selectedUser => {
        return matchQualifiedIds(originalUser.qualifiedId, selectedUser.qualifiedId);
      });
    })
    .map(user => {
      return user.qualifiedId;
    });

  return {usersToAdd, userIdsToRemove};
};
