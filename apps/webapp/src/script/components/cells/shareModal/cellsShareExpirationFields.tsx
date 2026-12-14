/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {useEffect, useMemo, useState, type FunctionComponent} from 'react';

import {createClock, type Clock} from '@enormora/clock/clock';
import {CalendarDate, getLocalTimeZone, type DateValue} from '@internationalized/date';
import {isNull, isNullOrUndefined, isNonEmptyString, isUndefined} from '@sindresorhus/is';
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  DateInput,
  DatePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  I18nProvider,
  Popover,
} from 'react-aria-components';

import {
  calendarButtonStyles,
  calendarCellStyles,
  calendarGridStyles,
  calendarGridHeaderStyles,
  calendarHeaderCellStyles,
  calendarHeaderStyles,
  calendarHeadingStyles,
  calendarIconStyles,
  calendarNavButtonStyles,
  calendarPopoverStyles,
  dateInputStyles,
  datePickerGroupStyles,
  datePickerGroupFocusStyles,
  dateSegmentStyles,
  expirationContentStyles,
  expirationFieldsRowStyles,
  expirationLabelStyles,
  timeSelectLabelVisuallyHiddenStyles,
  timeSelectMenuStyles,
  timeSelectStyles,
  timeSelectWrapperStyles,
  expirationErrorBorderStyles,
  expirationErrorLabelStyles,
  expirationErrorTextStyles,
  timeSelectMenuPortalStyles,
} from './cellsShareExpirationStyles';

import {Select, type Option} from '../../../uiKit/inputs/select/select';
import {Label} from '../../../uiKit/typography/label/label';

const hoursPerHalfDay = 12;
const twelveHourClockOffset = 11;
const timeComponentDigitCount = 2;
const timeOptionIntervalInMinutes = 15;
const minutesPerHour = 60;
type CellsShareExpirationClock = Pick<Clock, 'currentDate' | 'currentUnixEpochMilliseconds'>;

interface CellsShareExpirationFieldsLabels {
  expiresLabel: string;
  dateAriaLabel: string;
  timeAriaLabel: string;
  openCalendarLabel: string;
  previousMonthLabel: string;
  nextMonthLabel: string;
}

interface CellsShareExpirationFieldsProps {
  labels: CellsShareExpirationFieldsLabels;
  errorText: string;
  dateTime?: Date | null;
  clock?: CellsShareExpirationClock;
  onChange?: (nextValue: CellsShareExpirationSelection) => void;
}

export interface CellsShareExpirationSelection {
  date: DateValue | null;
  dateTime: Date | null;
  isInvalid: boolean;
  time: Option | null;
}

type ParseTimeLabelResult = {hour24: number; minutes: number};
const parseTimeLabel = (value: string | number): ParseTimeLabelResult => {
  const [timePart, periodPart] = `${value}`.trim().split(' ');
  const [hourPart, minutePart] = (isNonEmptyString(timePart) ? timePart : '').split(':');
  const hour = Number(hourPart);
  const minutes = Number(minutePart);
  const isPm = (isNonEmptyString(periodPart) ? periodPart : '').toUpperCase() === 'PM';
  let hour24 = 0;
  if (Number.isFinite(hour)) {
    if (isPm) {
      hour24 = (hour % hoursPerHalfDay) + hoursPerHalfDay;
    } else {
      hour24 = hour % hoursPerHalfDay;
    }
  }
  const safeMinutes = Number.isFinite(minutes) ? minutes : 0;

  return {hour24, minutes: safeMinutes};
};

const formatTimeLabel = (hour24: number, minutes: number): string => {
  const hour12 = ((hour24 + twelveHourClockOffset) % hoursPerHalfDay) + 1;
  const period = hour24 < hoursPerHalfDay ? 'AM' : 'PM';
  return `${hour12}:${String(minutes).padStart(timeComponentDigitCount, '0')} ${period}`;
};

export const getNextHourDateTime = (currentDate: Date): Date => {
  const plusOneHour = new Date(currentDate);
  plusOneHour.setHours(plusOneHour.getHours() + 1);
  return plusOneHour;
};

const buildTimeOptions = (): Option[] => {
  return Array.from({length: 96}, (arrayElement, timeOptionIndex) => {
    const totalMinutes = timeOptionIndex * timeOptionIntervalInMinutes;
    const hour24 = Math.floor(totalMinutes / minutesPerHour);
    const minutes = totalMinutes % minutesPerHour;
    const label = formatTimeLabel(hour24, minutes);
    return {value: label, label};
  });
};

const getInitialState = (dateTime: Date | null | undefined, currentDate: Date): {time: Option; date: DateValue} => {
  const effectiveDateTime = dateTime ?? getNextHourDateTime(currentDate);
  const hour24 = effectiveDateTime.getHours();
  const minutes = effectiveDateTime.getMinutes();
  const timeLabel = formatTimeLabel(hour24, minutes);
  return {
    time: {value: timeLabel, label: timeLabel},
    date: new CalendarDate(
      effectiveDateTime.getFullYear(),
      effectiveDateTime.getMonth() + 1,
      effectiveDateTime.getDate(),
    ),
  };
};

export const CellsShareExpirationFields: FunctionComponent<CellsShareExpirationFieldsProps> = ({
  labels,
  errorText,
  dateTime,
  clock,
  onChange,
}: CellsShareExpirationFieldsProps) => {
  const currentClock = useMemo(() => {
    return clock ?? createClock();
  }, [clock]);
  const timeOptions = useMemo(() => {
    return buildTimeOptions();
  }, []);
  const [initialState] = useState(() => {
    return getInitialState(dateTime, currentClock.currentDate);
  });
  const [selectedTime, setSelectedTime] = useState<Option>(initialState.time);
  const [selectedDate, setSelectedDate] = useState<DateValue | null>(initialState.date);
  const menuMaxHeight = 200;
  const portalContainer = typeof document === 'undefined' ? undefined : document.body;
  const popoverStyle = {zIndex: 10000020};
  const labelId = 'cells-share-expiration-label';
  const selectedDateTime = useMemo(() => {
    if (selectedDate === null || typeof selectedTime.value !== 'string' || selectedTime.value.length === 0) {
      return null;
    }

    const {hour24, minutes} = parseTimeLabel(selectedTime.value);
    const date = selectedDate.toDate(getLocalTimeZone());
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour24, minutes, 0, 0);
  }, [selectedDate, selectedTime]);
  const isExpirationInvalid = useMemo(() => {
    return !isNull(selectedDateTime) && selectedDateTime.getTime() < currentClock.currentUnixEpochMilliseconds;
  }, [selectedDateTime, currentClock]);
  const dateGroupStyles = isExpirationInvalid
    ? {...datePickerGroupStyles, ...expirationErrorBorderStyles}
    : {...datePickerGroupStyles, ...datePickerGroupFocusStyles};
  const timeControlStyles = timeSelectStyles;
  const labelStyles = isExpirationInvalid
    ? {...expirationLabelStyles, ...expirationErrorLabelStyles}
    : expirationLabelStyles;

  useEffect(() => {
    onChange?.({
      date: selectedDate,
      dateTime: selectedDateTime,
      isInvalid: isExpirationInvalid,
      time: selectedTime ?? null,
    });
  }, [onChange, selectedDate, selectedDateTime, isExpirationInvalid, selectedTime]);

  return (
    <div css={expirationContentStyles}>
      <Label css={labelStyles} id={labelId}>
        {labels.expiresLabel}
      </Label>
      <div css={expirationFieldsRowStyles} role="group" aria-labelledby={labelId}>
        <I18nProvider locale="de-DE">
          <DatePicker aria-label={labels.dateAriaLabel} value={selectedDate} onChange={setSelectedDate}>
            <Group css={dateGroupStyles} data-uie-name="cells-share-expiration-date">
              <DateInput css={dateInputStyles}>
                {segment => {
                  return (
                    <DateSegment segment={segment} css={dateSegmentStyles}>
                      {segment.type === 'literal' ? '.' : segment.text}
                    </DateSegment>
                  );
                }}
              </DateInput>
              <Button css={calendarButtonStyles} aria-label={labels.openCalendarLabel}>
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false" css={calendarIconStyles}>
                  <g clipPath="url(#cells-share-calendar-clip)">
                    <path
                      d="M5.2 1V3.8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M10.8 1V3.8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M12.9 2.4004H3.1C2.3268 2.4004 1.7 3.0272 1.7 3.8004V13.6005C1.7 14.3737 2.3268 15.0005 3.1 15.0005H12.9C13.6733 15.0005 14.3001 14.3737 14.3001 13.6005V3.8004C14.3001 3.0272 13.6733 2.4004 12.9 2.4004Z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M1.7 6.5996H14.3"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                  <defs>
                    <clipPath id="cells-share-calendar-clip">
                      <rect width="16" height="16" fill="white" />
                    </clipPath>
                  </defs>
                </svg>
              </Button>
            </Group>
            <Popover
              css={calendarPopoverStyles}
              style={popoverStyle}
              placement="top start"
              shouldFlip={false}
              offset={8}
              {...(!isUndefined(portalContainer) ? {portalContainer} : {})}
            >
              <Dialog>
                <Calendar>
                  <div css={calendarHeaderStyles}>
                    <Button slot="previous" aria-label={labels.previousMonthLabel} css={calendarNavButtonStyles}>
                      ‹
                    </Button>
                    <Heading css={calendarHeadingStyles} />
                    <Button slot="next" aria-label={labels.nextMonthLabel} css={calendarNavButtonStyles}>
                      ›
                    </Button>
                  </div>
                  <CalendarGrid css={calendarGridStyles}>
                    <CalendarGridHeader css={calendarGridHeaderStyles}>
                      {day => {
                        return <CalendarHeaderCell css={calendarHeaderCellStyles}>{day}</CalendarHeaderCell>;
                      }}
                    </CalendarGridHeader>
                    <CalendarGridBody>
                      {date => {
                        return <CalendarCell date={date} css={calendarCellStyles} />;
                      }}
                    </CalendarGridBody>
                  </CalendarGrid>
                </Calendar>
              </Dialog>
            </Popover>
          </DatePicker>
        </I18nProvider>
        <div css={timeSelectWrapperStyles}>
          <label htmlFor="cells-share-expiration-time" css={timeSelectLabelVisuallyHiddenStyles}>
            {labels.timeAriaLabel}
          </label>
          <Select
            id="cells-share-expiration-time"
            dataUieName="cells-share-expiration-time"
            options={timeOptions}
            value={selectedTime}
            selectContainerCSS={timeControlStyles}
            selectControlCSS={timeControlStyles}
            menuCSS={timeSelectMenuStyles}
            menuPlacement="top"
            maxMenuHeight={menuMaxHeight}
            {...(!isUndefined(portalContainer) ? {menuPortalTarget: portalContainer} : {})}
            onChange={option => {
              if (!isNullOrUndefined(option)) {
                setSelectedTime(option as Option);
              }
            }}
            markInvalid={isExpirationInvalid}
            selectMenuPortalCSS={timeSelectMenuPortalStyles}
          />
        </div>
      </div>
      {isExpirationInvalid && <p css={expirationErrorTextStyles}>{errorText}</p>}
    </div>
  );
};
