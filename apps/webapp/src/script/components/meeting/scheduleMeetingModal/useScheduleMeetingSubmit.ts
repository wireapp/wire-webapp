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

import {useCallback, useState} from 'react';

import type {Clock} from '@enormora/clock/clock';
import {type Maybe, task, type Task} from 'true-myth';

import {
  type ScheduleMeetingFormState,
  type ScheduleMeetingSubmitResult,
  scheduleMeetingSubmitResults,
} from './scheduleMeetingTypes';
import {type ScheduleMeetingMode, scheduleMeetingModes} from './scheduleMeetingValidationTypes';
import {useScheduleMeetingModal} from './useScheduleMeetingModal';

import type {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {useApplicationContext, useMainViewModel} from '../../../page/rootProvider';
import type {User} from '../../../repositories/entity/user/user';
import {mapScheduleFormToMeetingCommand} from '../mapScheduleFormToMeetingCommand';
import {mapScheduleFormToUpdateMeetingCommand} from '../mapScheduleFormToUpdateMeetingCommand';
import {showMeetingLinkConfirmation} from '../meetingLink/meetingLinkConfirmation';
import {useMeetingStore} from '../meetingStore/meetingStoreProvider';
import {meetingSubmitErrors, type MeetingSubmitErrors} from '../meetingSubmitErrors';
import type {MeetingSubmitSuccess, ScheduleMeetingSuccess} from '../shared/service/meetingService';
import {syncMeetingConversationName} from '../shared/service/syncMeetingConversationName';
import {getScheduleMeetingSubmitErrorTranslationKeys} from '../shared/submit/meetingSubmitErrorKeys';
import {
  isMeetingPersistedDespiteSubmitError,
  shouldRefreshMeetingsListAfterSubmitError,
} from '../shared/submit/shouldRefreshMeetingsListAfterSubmitError';
import {showMeetingConversationRenameFailedModal} from '../shared/submit/showMeetingConversationRenameFailedModal';
import {showMeetingPartialAddFailureModal} from '../shared/submit/showMeetingPartialAddFailureModal';
import {showMeetingSubmitError} from '../shared/submit/showMeetingSubmitError';
import type {ScheduleMeetingCommand, UpdateMeetingCommand} from '../shared/types/meetingCommandTypes';

type SubmitMeetingParams = {
  formState: ScheduleMeetingFormState;
  mode: ScheduleMeetingMode;
  editingMeetingId: Maybe<QualifiedId>;
  qualifiedConversation: Maybe<QualifiedId>;
  originalTitle: string;
  originalStart: Maybe<Date>;
  originalEnd: Maybe<Date>;
  originalRecurrence: ScheduleMeetingFormState['recurrence'];
  originalSelectedUsers: User[];
  originalInvitedEmails: string[];
  clock: Clock;
  scheduleMeeting: (command: ScheduleMeetingCommand) => Task<ScheduleMeetingSuccess, MeetingSubmitErrors>;
  updateMeeting: (command: UpdateMeetingCommand) => Task<MeetingSubmitSuccess, MeetingSubmitErrors>;
};

type SubmitMeetingSuccess = ScheduleMeetingSuccess | MeetingSubmitSuccess;

const submitMeeting = ({
  formState,
  mode,
  editingMeetingId,
  qualifiedConversation,
  originalTitle,
  originalStart,
  originalEnd,
  originalRecurrence,
  originalSelectedUsers,
  originalInvitedEmails,
  clock,
  scheduleMeeting,
  updateMeeting,
}: SubmitMeetingParams): Task<SubmitMeetingSuccess, MeetingSubmitErrors> => {
  if (mode === scheduleMeetingModes.create) {
    const commandResult = mapScheduleFormToMeetingCommand(formState, clock);

    if (commandResult.isErr) {
      return task.reject(meetingSubmitErrors.createFailed);
    }

    return scheduleMeeting(commandResult.value);
  }

  if (editingMeetingId.isNothing) {
    return task.reject(meetingSubmitErrors.editMeetingIdMissing);
  }

  if (originalStart.isNothing || originalEnd.isNothing) {
    return task.reject(meetingSubmitErrors.originalMeetingTimesMissing);
  }

  const commandResult = mapScheduleFormToUpdateMeetingCommand({
    formState,
    meetingId: editingMeetingId.value,
    qualifiedConversation,
    originalTitle,
    originalStart: originalStart.value,
    originalEnd: originalEnd.value,
    originalRecurrence,
    originalSelectedUsers,
    originalInvitedEmails,
  });

  if (commandResult.isErr) {
    return task.reject(commandResult.error);
  }

  return updateMeeting(commandResult.value);
};

type UseScheduleMeetingSubmitResult = {
  isSubmitting: boolean;
  submit: (formState: ScheduleMeetingFormState) => Promise<ScheduleMeetingSubmitResult>;
};
export const useScheduleMeetingSubmit = (): UseScheduleMeetingSubmitResult => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const {translate, clock} = useApplicationContext();
  const {content} = useMainViewModel();
  const conversationRepository = content.repositories.conversation;
  const scheduleMeeting = useMeetingStore(state => {
    return state.scheduleMeeting;
  });
  const updateMeeting = useMeetingStore(state => {
    return state.updateMeeting;
  });
  const loadMeetings = useMeetingStore(state => {
    return state.loadMeetings;
  });
  const mode = useScheduleMeetingModal(state => {
    return state.mode;
  });
  const editingMeetingId = useScheduleMeetingModal(state => {
    return state.editingMeetingId;
  });
  const qualifiedConversation = useScheduleMeetingModal(state => {
    return state.qualifiedConversation;
  });
  const originalTitle = useScheduleMeetingModal(state => {
    return state.originalTitle;
  });
  const originalStart = useScheduleMeetingModal(state => {
    return state.originalStart;
  });
  const originalEnd = useScheduleMeetingModal(state => {
    return state.originalEnd;
  });
  const originalRecurrence = useScheduleMeetingModal(state => {
    return state.originalRecurrence;
  });
  const originalSelectedUsers = useScheduleMeetingModal(state => {
    return state.originalSelectedUsers;
  });
  const originalInvitedEmails = useScheduleMeetingModal(state => {
    return state.originalInvitedEmails;
  });

  const submit = useCallback(
    async (formState: ScheduleMeetingFormState): Promise<ScheduleMeetingSubmitResult> => {
      setIsSubmitting(true);

      const submitResult = await submitMeeting({
        formState,
        mode,
        editingMeetingId,
        qualifiedConversation,
        originalTitle,
        originalStart,
        originalEnd,
        originalRecurrence,
        originalSelectedUsers,
        originalInvitedEmails,
        clock,
        scheduleMeeting,
        updateMeeting,
      });

      if (submitResult.isErr) {
        if (shouldRefreshMeetingsListAfterSubmitError(submitResult.error)) {
          await task.tryOrElse(() => {
            return meetingSubmitErrors.refreshFailed;
          }, loadMeetings);
        }

        setIsSubmitting(false);

        if (submitResult.error === meetingSubmitErrors.conversationRenameFailed && qualifiedConversation.isJust) {
          showMeetingConversationRenameFailedModal({
            translate,
            retryRename: () => {
              return syncMeetingConversationName(conversationRepository, {
                qualifiedConversationId: qualifiedConversation.value,
                title: formState.title.trim(),
              });
            },
          });
        } else {
          showMeetingSubmitError(translate, submitResult.error, getScheduleMeetingSubmitErrorTranslationKeys(mode));
        }

        return isMeetingPersistedDespiteSubmitError(submitResult.error)
          ? scheduleMeetingSubmitResults.setupFailed
          : scheduleMeetingSubmitResults.submitFailed;
      }

      if (submitResult.value.failedToAdd.length > 0) {
        showMeetingPartialAddFailureModal({
          failedToAdd: submitResult.value.failedToAdd,
          users: formState.selectedUsers,
          translate,
        });

        setIsSubmitting(false);

        return scheduleMeetingSubmitResults.setupFailed;
      }

      if (mode === scheduleMeetingModes.create && 'link' in submitResult.value) {
        showMeetingLinkConfirmation({
          link: submitResult.value.link,
          hasPassword: submitResult.value.hasPassword,
          translate,
        });
      }

      setIsSubmitting(false);

      return scheduleMeetingSubmitResults.succeeded;
    },
    [
      conversationRepository,
      editingMeetingId,
      loadMeetings,
      mode,
      originalRecurrence,
      originalTitle,
      originalStart,
      originalEnd,
      originalSelectedUsers,
      originalInvitedEmails,
      qualifiedConversation,
      scheduleMeeting,
      translate,
      updateMeeting,
      clock,
    ],
  );

  return {isSubmitting, submit};
};
