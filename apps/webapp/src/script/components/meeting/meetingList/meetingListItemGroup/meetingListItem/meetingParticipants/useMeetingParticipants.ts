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

import {useMemo} from 'react';

import {container} from 'tsyringe';

import {getMeetingParticipantsForDisplay} from './getMeetingParticipantsForDisplay';

import type {QualifiedId} from '../../../../../../apiClient/user/qualifiedId';
import type {Conversation} from '../../../../../../repositories/entity/conversation';
import type {User} from '../../../../../../repositories/entity/user/user';
import {UserState} from '../../../../../../repositories/user/userState';
import {useKoSubscribableChildren} from '../../../../../../util/componentUtil';
import {matchQualifiedIds} from '../../../../../../util/qualifiedId';

export const useMeetingParticipants = (conversation: Conversation, qualifiedCreator: QualifiedId): User[] => {
  const userState = container.resolve(UserState);
  const selfUser = userState.self();
  const {participating_user_ets: participants} = useKoSubscribableChildren(conversation, ['participating_user_ets']);
  const {users} = useKoSubscribableChildren(userState, ['users']);
  const organizerUser = users.find(user => {
    return matchQualifiedIds(user.qualifiedId, qualifiedCreator);
  });

  return useMemo(() => {
    return getMeetingParticipantsForDisplay(participants, selfUser, qualifiedCreator, organizerUser);
  }, [participants, selfUser, qualifiedCreator, organizerUser]);
};
