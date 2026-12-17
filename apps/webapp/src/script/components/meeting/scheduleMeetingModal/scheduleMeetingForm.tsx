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

import type {ComponentProps, FunctionComponent} from 'react';
import {useCallback, useEffect, useMemo, useRef} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {Maybe, maybe} from 'true-myth';

import {
  SCHEDULE_MEETING_RECURRENCE_OPTIONS,
  SCHEDULE_MEETING_RECURRENCE_TRANSLATION_KEYS,
} from './scheduleMeetingRecurrence';
import {
  type ScheduleMeetingFormDisplayErrors,
  type ScheduleMeetingFormState,
  type ScheduleMeetingRecurrenceOption,
} from './scheduleMeetingTypes';
import {type ScheduleMeetingMode, scheduleMeetingModes} from './scheduleMeetingValidationTypes';

import {currentLanguage} from '../../../auth/localeConfig';
import {useApplicationContext} from '../../../page/rootProvider';
import type {User} from '../../../repositories/entity/user/user';
import {CircleCloseIcon} from '../../../uiKit/dataDisplay/icon/circleCloseIcon';
import {DatePickerField} from '../../../uiKit/inputs/datePickerField/datePickerField';
import {combineDateAndTime, dateValueFromDate} from '../../../uiKit/inputs/dateTimePickerField/dateTimeUtils';
import {ErrorMessage} from '../../../uiKit/inputs/errorMessage/errorMessage';
import {Input} from '../../../uiKit/inputs/input/input';
import {Select} from '../../../uiKit/inputs/select/select';
import {TimePickerField} from '../../../uiKit/inputs/timePickerField/timePickerField';
import {nearestTimeOptionFromDate, TIME_INTERVAL_MINUTES} from '../../../uiKit/inputs/timePickerField/timePickerUtils';
import {getOverlayPortalContainer} from '../../../uiKit/utils/overlayPortal';
import {getRegionalDateLocale} from '../../../util/regionalDateLocale';
import {useMeetingsPremiumFeatureFlag} from '../../../util/useMeetingsPremiumFeatureFlag';
import {MeetingParticipantsPicker} from '../meetingParticipantsPicker/meetingParticipantsPicker';
import {MeetingLinkForm} from '../shared/meetingLinkForm/meetingLinkForm';
import {embeddedPasswordHeadingStyles} from '../shared/meetingLinkForm/meetingLinkForm.styles';
import {useMeetingParticipants} from '../shared/participants/useMeetingParticipants';
import {
  scheduleMeetingFormBottomWrapperCss,
  scheduleMeetingFormColumnCss,
  scheduleMeetingFormDividerCss,
  scheduleMeetingFormLayoutCss,
  scheduleMeetingFormLeftColumnCss,
  scheduleMeetingParticipantsSectionCss,
  scheduleMeetingRecurrenceSelectWrapperStyles,
  scheduleMeetingSelectMenuPortalStyles,
  scheduleMeetingTimeFieldsRowCss,
  scheduleMeetingTitleClearButtonStyles,
  scheduleMeetingTitleInputStyles,
  scheduleMeetingTitleInputWrapperStyles,
} from '../shared/styles/meetingForm.styles';

const millisecondsPerSecond = 1000;
const secondsPerMinute = 60;

const firstNonEmptyError = (...errorMessages: (string | undefined)[]): string | undefined => {
  return errorMessages.find(message => {
    return isNonEmptyString(message);
  });
};

export interface ScheduleMeetingFormProps {
  isOpen: boolean;
  mode: ScheduleMeetingMode;
  formState: ScheduleMeetingFormState;
  errors: ScheduleMeetingFormDisplayErrors;
  onTitleChange: (title: string) => void;
  onStartChange: (start: Maybe<Date>) => void;
  onEndChange: (end: Maybe<Date>) => void;
  onRecurrenceChange: (recurrence: ScheduleMeetingRecurrenceOption) => void;
  onSelectedUsersChange: (users: User[]) => void;
  onInvitedEmailsChange?: (emails: string[]) => void;
  onParticipantsFilterChange: (filter: string) => void;
  onPasswordChange?: (password: string) => void;
  onPasswordConfirmationChange?: (password: string) => void;
  selfUser: User;
}

export const ScheduleMeetingForm: FunctionComponent<ScheduleMeetingFormProps> = ({
  isOpen,
  mode,
  formState,
  errors,
  onTitleChange,
  onStartChange,
  onEndChange,
  onRecurrenceChange,
  onSelectedUsersChange,
  onInvitedEmailsChange,
  onParticipantsFilterChange,
  onPasswordChange,
  onPasswordConfirmationChange,
  selfUser,
}: ScheduleMeetingFormProps) => {
  const titleInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const {mainViewModel, translate, clock} = useApplicationContext();
  const {users} = useMeetingParticipants();
  const isMeetingsPremiumEnabled = useMeetingsPremiumFeatureFlag();
  const portalContainer = getOverlayPortalContainer();
  const regionalLocale = getRegionalDateLocale();

  const contentViewModel = mainViewModel.content;
  const conversationRepository = contentViewModel.repositories.conversation;
  const searchRepository = contentViewModel.repositories.search;
  const teamRepository = contentViewModel.repositories.team;

  const recurrenceSelectOptions = useMemo(() => {
    return SCHEDULE_MEETING_RECURRENCE_OPTIONS.map(value => {
      return {
        value,
        label: translate(SCHEDULE_MEETING_RECURRENCE_TRANSLATION_KEYS[value]),
      };
    });
  }, [translate]);

  const selectedRecurrenceOption = useMemo(() => {
    return recurrenceSelectOptions.find(option => {
      return option.value === formState.recurrence;
    });
  }, [formState.recurrence, recurrenceSelectOptions]);

  const dateTimePickerLabels = useMemo(() => {
    return {
      openCalendarLabel: translate('meetings.scheduleModal.openCalendarAriaLabel'),
      previousMonthLabel: translate('meetings.scheduleModal.previousMonthAriaLabel'),
      nextMonthLabel: translate('meetings.scheduleModal.nextMonthAriaLabel'),
    };
  }, [translate]);

  const todayValue = dateValueFromDate(clock.currentDate);
  const currentDateTime = useMemo(() => {
    return new Date(clock.currentUnixEpochMilliseconds);
  }, [clock.currentUnixEpochMilliseconds]);

  const getMinTimeForDate = useCallback(
    (date: Date | null): Date | null => {
      if (date === null) {
        return null;
      }

      const today = clock.currentDate;
      const isToday =
        date.getFullYear() === today.getFullYear() &&
        date.getMonth() === today.getMonth() &&
        date.getDate() === today.getDate();

      return isToday ? currentDateTime : null;
    },
    [clock, currentDateTime],
  );

  const startMinTime = useMemo(() => {
    return mode === scheduleMeetingModes.edit ? null : getMinTimeForDate(formState.start.unwrapOr(null));
  }, [formState.start, getMinTimeForDate, mode]);

  const endMinTime = useMemo(() => {
    return mode === scheduleMeetingModes.edit ? null : getMinTimeForDate(formState.end.unwrapOr(null));
  }, [formState.end, getMinTimeForDate, mode]);

  const startErrorText = firstNonEmptyError(
    errors.startInPast,
    formState.start.isNothing ? errors.missingTimes : undefined,
  );
  const endErrorText = firstNonEmptyError(
    errors.endInPast,
    errors.endBeforeStart,
    formState.end.isNothing ? errors.missingTimes : undefined,
  );

  const startDate = formState.start.map(dateValueFromDate).unwrapOr(null);
  const startTime = formState.start
    .map(value => {
      return nearestTimeOptionFromDate(value, regionalLocale);
    })
    .unwrapOr(null);
  const endTime = formState.end
    .map(value => {
      return nearestTimeOptionFromDate(value, regionalLocale);
    })
    .unwrapOr(null);

  const handleDateChange = (date: Parameters<ComponentProps<typeof DatePickerField>['onChange']>[0]): void => {
    if (date === null) {
      onStartChange(maybe.nothing());
      return;
    }

    const currentStart = formState.start.unwrapOr(
      new Date(clock.currentUnixEpochMilliseconds + TIME_INTERVAL_MINUTES * secondsPerMinute * millisecondsPerSecond),
    );
    const nextStart = combineDateAndTime(date, nearestTimeOptionFromDate(currentStart, regionalLocale));
    const adjustedStart =
      mode === scheduleMeetingModes.create &&
      nextStart !== null &&
      nextStart.getTime() <= clock.currentUnixEpochMilliseconds
        ? null
        : nextStart;
    onStartChange(Maybe.of(adjustedStart));
  };

  const handleTimeChange = (value: Parameters<ComponentProps<typeof TimePickerField>['onChange']>[0]): void => {
    if (value === null || formState.start.isNothing) {
      onStartChange(maybe.nothing());
      return;
    }

    const nextStart = combineDateAndTime(dateValueFromDate(formState.start.value), value);
    onStartChange(Maybe.of(nextStart));
  };

  const handleEndTimeChange = (value: Parameters<ComponentProps<typeof TimePickerField>['onChange']>[0]): void => {
    if (value === null || formState.end.isNothing) {
      onEndChange(maybe.nothing());
      return;
    }

    const endDate = formState.start.map(dateValueFromDate).unwrapOr(dateValueFromDate(formState.end.value));
    const nextEnd = combineDateAndTime(endDate, value);
    onEndChange(Maybe.of(nextEnd));
  };

  useEffect(() => {
    if (isOpen) {
      titleInputRef.current?.focus();
    }
  }, [isOpen]);

  return (
    <div css={scheduleMeetingFormLayoutCss} data-uie-name="schedule-meeting-form" data-uie-mode={mode}>
      <div css={scheduleMeetingFormLeftColumnCss}>
        <Input
          id="schedule-meeting-title"
          required
          ref={titleInputRef}
          autoComplete="off"
          data-uie-name="schedule-meeting-title"
          label={translate('meetings.scheduleModal.titleLabel')}
          placeholder={translate('meetings.scheduleModal.titlePlaceholder')}
          value={formState.title}
          onChange={event => {
            return onTitleChange(event.currentTarget.value);
          }}
          markInvalid={isNonEmptyString(errors.title)}
          error={
            isNonEmptyString(errors.title) ? (
              <ErrorMessage data-uie-name="schedule-meeting-title-error">{errors.title}</ErrorMessage>
            ) : undefined
          }
          inputCSS={scheduleMeetingTitleInputStyles}
          wrapperCSS={scheduleMeetingTitleInputWrapperStyles}
          endContent={
            formState.title.length > 0 && !isNonEmptyString(errors.title) ? (
              <button
                type="button"
                onClick={() => {
                  return onTitleChange('');
                }}
                css={scheduleMeetingTitleClearButtonStyles}
                aria-label={translate('accessibility.userProfileDeleteEntry')}
              >
                <CircleCloseIcon />
              </button>
            ) : undefined
          }
        />

        <div css={scheduleMeetingParticipantsSectionCss}>
          <MeetingParticipantsPicker
            id="schedule-meeting-participants"
            dataUieName="schedule-meeting-participants"
            users={users}
            selectedUsers={formState.selectedUsers}
            invitedEmails={formState.invitedEmails}
            onInvitedEmailsChange={onInvitedEmailsChange}
            onSelectedUsersChange={onSelectedUsersChange}
            filter={formState.participantsFilter}
            onFilterChange={onParticipantsFilterChange}
            selfUser={selfUser}
            searchRepository={searchRepository}
            teamRepository={teamRepository}
            conversationRepository={conversationRepository}
            label={translate('meetings.scheduleModal.participantsLabel')}
            placeholder={translate(
              isMeetingsPremiumEnabled
                ? 'meetings.scheduleModal.participantsEmailPlaceholder'
                : 'meetings.scheduleModal.participantsPlaceholder',
            )}
            popoverPortalContainer={portalContainer}
          />
        </div>
        {mode === scheduleMeetingModes.create && isMeetingsPremiumEnabled && (
          <MeetingLinkForm
            translate={translate}
            heading={<h3 css={embeddedPasswordHeadingStyles}>{translate('meetings.meetingLink.title')}</h3>}
            onGeneratePassword={password => {
              onPasswordChange?.(password);
              onPasswordConfirmationChange?.(password);
            }}
            passwordValue={formState.password}
            passwordValueRef={passwordInputRef}
            passwordError={errors.password}
            passwordConfirmationError={errors.passwordConfirmation}
            onPasswordValueChange={password => {
              return onPasswordChange?.(password);
            }}
            isPasswordInputMarkInvalid={isNonEmptyString(errors.password)}
            passwordConfirmationValue={formState.passwordConfirmation}
            onPasswordConfirmationChange={password => {
              return onPasswordConfirmationChange?.(password);
            }}
            isPasswordConfirmationMarkInvalid={isNonEmptyString(errors.passwordConfirmation)}
            copyDisabled={!isNonEmptyString(formState.password) || isNonEmptyString(errors.password)}
          />
        )}
      </div>

      <div css={scheduleMeetingFormDividerCss} aria-hidden="true" />

      <div css={scheduleMeetingFormColumnCss}>
        <DatePickerField
          id="schedule-meeting-date"
          dataUieName="schedule-meeting-date"
          label={translate('meetings.scheduleModal.dateLabel')}
          value={startDate}
          onChange={handleDateChange}
          labels={dateTimePickerLabels}
          locale={currentLanguage()}
          markInvalid={isNonEmptyString(startErrorText)}
          minValue={todayValue}
          popoverPortalContainer={portalContainer}
          wrapperCSS={scheduleMeetingFormBottomWrapperCss}
        />

        <div css={scheduleMeetingTimeFieldsRowCss}>
          <div>
            <TimePickerField
              id="schedule-meeting-start-time"
              dataUieName="schedule-meeting-start-time"
              label={translate('meetings.scheduleModal.startsLabel')}
              value={startTime}
              onChange={handleTimeChange}
              locale={regionalLocale}
              markInvalid={isNonEmptyString(startErrorText)}
              minTime={startMinTime}
              menuPortalTarget={portalContainer}
              wrapperCSS={scheduleMeetingFormBottomWrapperCss}
            />
            {isNonEmptyString(startErrorText) && (
              <ErrorMessage data-uie-name="schedule-meeting-start-time-error">{startErrorText}</ErrorMessage>
            )}
          </div>

          <div>
            <TimePickerField
              id="schedule-meeting-end-time"
              dataUieName="schedule-meeting-end-time"
              label={translate('meetings.scheduleModal.endsLabel')}
              value={endTime}
              onChange={handleEndTimeChange}
              locale={regionalLocale}
              markInvalid={isNonEmptyString(endErrorText)}
              minTime={endMinTime}
              menuPortalTarget={portalContainer}
              wrapperCSS={scheduleMeetingFormBottomWrapperCss}
            />
            {isNonEmptyString(endErrorText) && (
              <ErrorMessage data-uie-name="schedule-meeting-end-time-error">{endErrorText}</ErrorMessage>
            )}
          </div>
        </div>

        <Select
          id="schedule-meeting-recurrence"
          dataUieName="schedule-meeting-recurrence"
          label={translate('meetings.scheduleModal.repeatsLabel')}
          options={recurrenceSelectOptions}
          value={selectedRecurrenceOption}
          onChange={option => {
            if (!isNullOrUndefined(option)) {
              onRecurrenceChange(option.value as ScheduleMeetingRecurrenceOption);
            }
          }}
          menuPortalTarget={portalContainer}
          menuPosition="fixed"
          menuShouldScrollIntoView={false}
          selectMenuPortalCSS={scheduleMeetingSelectMenuPortalStyles}
          wrapperCSS={scheduleMeetingRecurrenceSelectWrapperStyles}
        />
      </div>
    </div>
  );
};
