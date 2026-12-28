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

import type {CallGuest} from '../../../apiClient/conversation/callGuest';
import {BackendErrorLabel} from '../../../apiClient/http/backendErrorLabel';
import type {User} from '../../../repositories/entity/user/user';
import {matchQualifiedIds} from '../../../util/qualifiedId';
import {isBackendError} from '../../../util/typePredicateUtil';

/** Users that can still be invited: not the self user, not a member of the conversation and not invited yet */
export const getInvitableUsers = (input: {
  readonly users: readonly User[];
  readonly conversationUsers: readonly User[];
  readonly guests: readonly CallGuest[];
  readonly query: string;
}): User[] => {
  const normalizedQuery = input.query.trim().toLocaleLowerCase();
  return input.users.filter(user => {
    if (user.isMe || user.isService) {
      return false;
    }
    const isConversationUser = input.conversationUsers.some(conversationUser => {
      return matchQualifiedIds(conversationUser.qualifiedId, user.qualifiedId);
    });
    const isGuest = input.guests.some(guest => {
      return matchQualifiedIds(guest.qualified_id, user.qualifiedId);
    });
    if (isConversationUser || isGuest) {
      return false;
    }
    if (normalizedQuery.length === 0) {
      return true;
    }
    return (
      user.name().toLocaleLowerCase().includes(normalizedQuery) ||
      user.username().toLocaleLowerCase().includes(normalizedQuery)
    );
  });
};

type CallGuestsErrorKey = 'callGuestsErrorLimitReached' | 'callGuestsInvitationsDisabled' | 'callGuestsErrorGeneric';

/** Maps a failed request to a message that does not leak any detail of the failure */
export const getCallGuestsErrorKey = (error: unknown): CallGuestsErrorKey => {
  if (isBackendError(error)) {
    switch (error.label) {
      case BackendErrorLabel.TOO_MANY_CALL_GUESTS: {
        return 'callGuestsErrorLimitReached';
      }
      case BackendErrorLabel.CALL_INVITATIONS_DISABLED: {
        return 'callGuestsInvitationsDisabled';
      }
      default: {
        return 'callGuestsErrorGeneric';
      }
    }
  }
  return 'callGuestsErrorGeneric';
};
