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

import {isEmptyArray, isNullOrUndefined} from '@sindresorhus/is';
import {Task, task} from 'true-myth';

import {syncMeetingConversationName} from './syncMeetingConversationName';

import type {CreateMeeting} from '../../../../apiClient/meetings/createMeeting';
import type {MeetingWithConversation} from '../../../../apiClient/meetings/meeting';
import type {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import type {AddUsersFailure} from '../../../../core/conversation/conversationService/conversationService.types';
import type {User} from '../../../../repositories/entity/user/user';
import {getLogger} from '../../../../util/logger';
import {computeParticipantDiff} from '../../computeMeetingParticipantDiff';
import {mapMeetNowCommandToCreateMeeting} from '../../mapMeetNowCommandToCreateMeeting';
import {mapScheduleCommandToCreateMeeting} from '../../mapScheduleCommandToCreateMeeting';
import {mapUpdateCommandToUpdateMeeting} from '../../mapUpdateCommandToUpdateMeeting';
import {
  type MeetingConversationSyncError,
  meetingConversationSyncErrors,
  syncMeetingConversationParticipants,
} from '../../meetingConversationSync';
import type {MeetingServiceDeps} from '../../meetingStore/meetingStoreDeps';
import {meetingSubmitErrors, type MeetingSubmitErrors} from '../../meetingSubmitErrors';
import type {MeetNowMeetingCommand, ScheduleMeetingCommand, UpdateMeetingCommand} from '../types/meetingCommandTypes';

const logger = getLogger('meetingService');

export type MeetingSubmitSuccess = {failedToAdd: AddUsersFailure[]};

export type CreateMeetingSuccess = MeetingSubmitSuccess & {
  qualifiedConversation: QualifiedId;
  qualifiedMeetingId: QualifiedId;
  link: string;
  hasPassword: boolean;
};

export type ScheduleMeetingSuccess = MeetingSubmitSuccess & {
  qualifiedMeetingId: QualifiedId;
  link: string;
  hasPassword: boolean;
};

const mapSyncErrorToSubmitError = (error: MeetingConversationSyncError): MeetingSubmitErrors => {
  switch (error) {
    case meetingConversationSyncErrors.removeFailed:
      return meetingSubmitErrors.removeParticipantsFailed;
    case meetingConversationSyncErrors.addFailed:
    case meetingConversationSyncErrors.establishFailed:
      return meetingSubmitErrors.addParticipantsFailed;
    case meetingConversationSyncErrors.conversationNotFound:
    case meetingConversationSyncErrors.groupIdMissing:
      return meetingSubmitErrors.addParticipantsFailed;
    default:
      return meetingSubmitErrors.addParticipantsFailed;
  }
};

const saveMeetingConversationFromResponse = (
  conversationRepository: MeetingServiceDeps['conversationRepository'],
  conversation: MeetingWithConversation['conversation'] | undefined,
  onFailure: MeetingSubmitErrors,
): Task<void, MeetingSubmitErrors> => {
  return !isNullOrUndefined(conversation)
    ? conversationRepository.saveMeetingConversationFromBackend(conversation).mapRejected(() => {
        return onFailure;
      })
    : task.resolve(undefined);
};

const createMeetingAndSyncParticipants = (
  createPayload: CreateMeeting,
  selectedUsers: User[],
  deps: MeetingServiceDeps,
): Task<CreateMeetingSuccess, MeetingSubmitErrors> => {
  return deps.meetingsRepository
    .createMeeting(createPayload)
    .mapRejected(() => {
      return meetingSubmitErrors.createFailed;
    })
    .andThen(createdMeeting => {
      return saveMeetingConversationFromResponse(
        deps.conversationRepository,
        createdMeeting.conversation,
        meetingSubmitErrors.conversationSetupFailed,
      ).andThen(() => {
        return syncMeetingConversationParticipants(deps.conversationRepository, {
          qualifiedConversationId: createdMeeting.qualified_conversation,
          selectedUsers,
          usersToAdd: selectedUsers,
          userIdsToRemove: [],
          isCreate: true,
        })
          .mapRejected(mapSyncErrorToSubmitError)
          .map(syncResult => {
            return {
              ...syncResult,
              qualifiedConversation: createdMeeting.qualified_conversation,
              qualifiedMeetingId: createdMeeting.qualified_id,
              link: createdMeeting.link,
              hasPassword: createdMeeting.has_password,
            };
          });
      });
    });
};

/**
 * Schedules a meeting and establishes the MLS conversation with selected participants.
 */
export const scheduleMeeting = (
  command: ScheduleMeetingCommand,
  deps: MeetingServiceDeps,
): Task<ScheduleMeetingSuccess, MeetingSubmitErrors> => {
  return createMeetingAndSyncParticipants(
    mapScheduleCommandToCreateMeeting(command, deps.deviceTimeZone),
    command.selectedUsers,
    deps,
  ).map(({failedToAdd, qualifiedMeetingId, link, hasPassword}) => {
    return {
      failedToAdd,
      qualifiedMeetingId,
      link,
      hasPassword,
    };
  });
};

/**
 * Creates an instant meeting and establishes the MLS conversation with selected participants.
 */
export const meetNowMeeting = (
  command: MeetNowMeetingCommand,
  deps: MeetingServiceDeps,
): Task<CreateMeetingSuccess, MeetingSubmitErrors> => {
  return createMeetingAndSyncParticipants(
    mapMeetNowCommandToCreateMeeting(command, deps.clock, deps.deviceTimeZone),
    command.selectedUsers,
    deps,
  );
};

const syncParticipantsAfterMeetingUpdate = (
  command: UpdateMeetingCommand,
  deps: MeetingServiceDeps,
  usersToAdd: User[],
  userIdsToRemove: QualifiedId[],
): Task<MeetingSubmitSuccess, MeetingSubmitErrors> => {
  if (isEmptyArray(usersToAdd) && isEmptyArray(userIdsToRemove)) {
    return task.resolve({failedToAdd: []});
  }

  if (command.qualifiedConversation.isNothing) {
    return task.reject(meetingSubmitErrors.addParticipantsFailed);
  }

  return syncMeetingConversationParticipants(deps.conversationRepository, {
    qualifiedConversationId: command.qualifiedConversation.value,
    selectedUsers: command.selectedUsers,
    usersToAdd,
    userIdsToRemove,
    isCreate: false,
  }).mapRejected(mapSyncErrorToSubmitError);
};

const hasMeetingMetadataChanged = (command: UpdateMeetingCommand): boolean => {
  return (
    command.title.trim() !== command.originalTitle.trim() ||
    command.start.getTime() !== command.originalStart.getTime() ||
    command.end.getTime() !== command.originalEnd.getTime() ||
    command.recurrence !== command.originalRecurrence
  );
};

/**
 * Removes email invitees before updating metadata so they do not receive update
 * emails, then syncs the conversation and invites new addresses with final details.
 */
export const updateMeeting = (
  command: UpdateMeetingCommand,
  deps: MeetingServiceDeps,
): Task<MeetingSubmitSuccess, MeetingSubmitErrors> => {
  const {usersToAdd, userIdsToRemove} = computeParticipantDiff(command.originalSelectedUsers, command.selectedUsers);
  // Compare addresses without case so changing only letter case does not resend invitations.
  const originalEmails = new Set(
    command.originalInvitedEmails.map(email => {
      return email.toLowerCase();
    }),
  );
  const selectedEmails = new Set(
    command.invitedEmails.map(email => {
      return email.toLowerCase();
    }),
  );
  const emailsToAdd = command.invitedEmails.filter(email => {
    return !originalEmails.has(email.toLowerCase());
  });
  const emailsToRemove = command.originalInvitedEmails.filter(email => {
    return !selectedEmails.has(email.toLowerCase());
  });

  const addEmails = (success: MeetingSubmitSuccess): Task<MeetingSubmitSuccess, MeetingSubmitErrors> => {
    return (
      emailsToAdd.length > 0
        ? deps.meetingsRepository.addInvitedEmails(command.meetingId, emailsToAdd)
        : task.resolve(undefined)
    )
      .mapRejected(error => {
        logger.warn('Failed to add invited emails', {error, meetingId: command.meetingId});
        return meetingSubmitErrors.emailInvitationsFailed;
      })
      .map(() => {
        return success;
      });
  };

  const continueAfterRemoval = (): Task<MeetingSubmitSuccess, MeetingSubmitErrors> => {
    if (!hasMeetingMetadataChanged(command)) {
      return syncParticipantsAfterMeetingUpdate(command, deps, usersToAdd, userIdsToRemove)
        .andThen(submitSuccess => {
          if ((isEmptyArray(usersToAdd) && isEmptyArray(userIdsToRemove)) || command.qualifiedConversation.isNothing) {
            return task.resolve(submitSuccess);
          }

          return syncMeetingConversationName(deps.conversationRepository, {
            qualifiedConversationId: command.qualifiedConversation.value,
            title: command.title,
          }).map(() => {
            return submitSuccess;
          });
        })
        .andThen(addEmails);
    }

    return deps.meetingsRepository
      .updateMeeting(command.meetingId, mapUpdateCommandToUpdateMeeting(command))
      .mapRejected(() => {
        return emailsToRemove.length > 0
          ? meetingSubmitErrors.emailRemovedButUpdateFailed
          : meetingSubmitErrors.updateFailed;
      })
      .andThen(updatedMeeting => {
        return saveMeetingConversationFromResponse(
          deps.conversationRepository,
          updatedMeeting.conversation,
          meetingSubmitErrors.conversationSetupFailed,
        )
          .andThen(() => {
            return syncParticipantsAfterMeetingUpdate(command, deps, usersToAdd, userIdsToRemove);
          })
          .andThen(submitSuccess => {
            return syncMeetingConversationName(deps.conversationRepository, {
              qualifiedConversationId: updatedMeeting.qualified_conversation,
              title: updatedMeeting.title,
            }).map(() => {
              return submitSuccess;
            });
          });
      })
      .andThen(addEmails);
  };

  return (
    emailsToRemove.length > 0
      ? deps.meetingsRepository.removeInvitedEmails(command.meetingId, emailsToRemove)
      : task.resolve(undefined)
  )
    .mapRejected(error => {
      logger.warn('Failed to remove invited emails', {error, meetingId: command.meetingId});
      return meetingSubmitErrors.updateFailed;
    })
    .andThen(continueAfterRemoval);
};
