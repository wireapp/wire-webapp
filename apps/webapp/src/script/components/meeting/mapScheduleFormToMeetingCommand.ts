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

import type {Clock} from '@enormora/clock/clock';
import {isNonEmptyString} from '@sindresorhus/is';
import {result, Result} from 'true-myth';

import {ScheduleFormErrors, scheduleFormErrors} from './scheduleFormErrors';
import {requireScheduleMeetingTimes} from './scheduleMeetingModal/requireScheduleMeetingTimes';
import type {ScheduleMeetingFormState} from './scheduleMeetingModal/scheduleMeetingTypes';
import {validateScheduleMeetingForm} from './scheduleMeetingModal/scheduleMeetingValidation';
import {
  emptyScheduleMeetingFormErrors,
  scheduleMeetingModes,
  type ScheduleMeetingFormErrors,
} from './scheduleMeetingModal/scheduleMeetingValidationTypes';
import type {ScheduleMeetingCommand} from './shared/types/meetingCommandTypes';

const mapScheduleFormErrorToFormErrors = (error: ScheduleFormErrors): ScheduleMeetingFormErrors => {
  switch (error) {
    case scheduleFormErrors.missingTimes:
      return {...emptyScheduleMeetingFormErrors(), missingTimes: 'meetings.scheduleModal.error.missingTimes'};
    case scheduleFormErrors.startInPast:
      return {...emptyScheduleMeetingFormErrors(), startInPast: 'meetings.schedule.errors.startInPast'};
    case scheduleFormErrors.endInPast:
      return {...emptyScheduleMeetingFormErrors(), endInPast: 'meetings.schedule.errors.endInPast'};
  }
};

export const mapScheduleFormToMeetingCommand = (
  formState: ScheduleMeetingFormState,
  clock: Clock,
): Result<ScheduleMeetingCommand, ScheduleMeetingFormErrors> => {
  const validationResult = validateScheduleMeetingForm({
    title: formState.title,
    start: formState.start,
    end: formState.end,
    password: formState.password,
    passwordConfirmation: formState.passwordConfirmation,
    clock,
    mode: scheduleMeetingModes.create,
  });

  if (validationResult.isErr) {
    return result.err(validationResult.error);
  }

  const timesResult = requireScheduleMeetingTimes(formState, clock);

  if (timesResult.isErr) {
    return result.err(mapScheduleFormErrorToFormErrors(timesResult.error));
  }

  const {start, end} = timesResult.value;

  return result.ok({
    title: formState.title.trim(),
    start,
    end,
    recurrence: formState.recurrence,
    selectedUsers: formState.selectedUsers,
    invitedEmails: formState.invitedEmails,
    ...(isNonEmptyString(formState.password?.trim()) ? {password: formState.password} : {}),
  });
};
