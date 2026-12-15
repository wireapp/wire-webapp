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

import {isNonEmptyString} from '@sindresorhus/is';
import {Task, task} from 'true-myth';

import type {QualifiedId} from '../../apiClient/user/qualifiedId';
import type {AddUsersFailure} from '../../core/conversation/conversationService/conversationService.types';
import type {ConversationRepository} from '../../repositories/conversation/conversationRepository';
import type {Conversation} from '../../repositories/entity/conversation';
import type {User} from '../../repositories/entity/user/user';

export const meetingConversationSyncErrors = {
  conversationNotFound: 'conversationNotFound',
  groupIdMissing: 'groupIdMissing',
  removeFailed: 'removeFailed',
  leaveFailed: 'leaveFailed',
  establishFailed: 'establishFailed',
  addFailed: 'addFailed',
} as const;

export type MeetingConversationSyncError =
  (typeof meetingConversationSyncErrors)[keyof typeof meetingConversationSyncErrors];

type SyncMeetingConversationParticipantsParams = {
  qualifiedConversationId: QualifiedId;
  selectedUsers: User[];
  usersToAdd: User[];
  userIdsToRemove: QualifiedId[];
  isCreate?: boolean;
};

const addUsers = (
  conversationRepository: ConversationRepository,
  conversation: Conversation,
  users: User[],
): Task<{failedToAdd: AddUsersFailure[]}, MeetingConversationSyncError> => {
  if (users.length === 0) {
    return task.resolve({failedToAdd: []});
  }

  return conversationRepository.safeAddUsers(conversation, users).mapRejected(() => {
    return meetingConversationSyncErrors.addFailed;
  });
};

const establishWithUsers = (
  conversationRepository: ConversationRepository,
  conversation: Conversation,
  userIdsToAdd: QualifiedId[],
): Task<{failedToAdd: AddUsersFailure[]}, MeetingConversationSyncError> => {
  const {groupId} = conversation;

  if (!isNonEmptyString(groupId)) {
    return task.reject(meetingConversationSyncErrors.groupIdMissing);
  }

  return conversationRepository
    .establishMeetingConversation({
      groupId,
      userIdsToAdd,
      conversationQualifiedId: conversation.qualifiedId,
    })
    .mapRejected(() => {
      return meetingConversationSyncErrors.establishFailed;
    });
};

const syncCreateParticipants = (
  conversationRepository: ConversationRepository,
  conversation: Conversation,
  usersToAdd: User[],
): Task<{failedToAdd: AddUsersFailure[]}, MeetingConversationSyncError> => {
  return establishWithUsers(
    conversationRepository,
    conversation,
    usersToAdd.map(user => {
      return user.qualifiedId;
    }),
  );
};

const syncUpdateParticipants = (
  conversationRepository: ConversationRepository,
  conversation: Conversation,
  usersToAdd: User[],
  userIdsToRemove: QualifiedId[],
): Task<{failedToAdd: AddUsersFailure[]}, MeetingConversationSyncError> => {
  return addUsers(conversationRepository, conversation, usersToAdd).andThen(addResult => {
    if (userIdsToRemove.length === 0) {
      return task.resolve(addResult);
    }

    return conversationRepository
      .safeRemoveMembers(conversation, userIdsToRemove)
      .mapRejected(() => {
        return meetingConversationSyncErrors.removeFailed;
      })
      .map(() => {
        return addResult;
      });
  });
};

export const syncMeetingConversationParticipants = (
  conversationRepository: ConversationRepository,
  {qualifiedConversationId, usersToAdd, userIdsToRemove, isCreate = false}: SyncMeetingConversationParticipantsParams,
): Task<{failedToAdd: AddUsersFailure[]}, MeetingConversationSyncError> => {
  return conversationRepository
    .safeGetConversationById(qualifiedConversationId)
    .mapRejected(() => {
      return meetingConversationSyncErrors.conversationNotFound;
    })
    .andThen(conversation => {
      return isCreate
        ? syncCreateParticipants(conversationRepository, conversation, usersToAdd)
        : syncUpdateParticipants(conversationRepository, conversation, usersToAdd, userIdsToRemove);
    });
};
