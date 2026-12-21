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

import {type FunctionComponent, type MouseEvent, useMemo, useRef, useState} from 'react';

import {CSSObject} from '@emotion/react';
import {DateValue} from '@internationalized/date';
import {isNonEmptyString} from '@sindresorhus/is';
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
  calendarGridHeaderStyles,
  calendarGridStyles,
  calendarHeaderCellStyles,
  calendarHeaderStyles,
  calendarHeadingStyles,
  calendarIconStyles,
  calendarNavButtonStyles,
  calendarPopoverStyles,
  dateInputStyles,
  datePickerGroupDisabledStyles,
  datePickerGroupFocusStyles,
  datePickerGroupInvalidStyles,
  datePickerGroupStyles,
  datePickerWrapperStyles,
  dateSegmentStyles,
} from './datePickerField.styles';

import {CalendarIcon} from '../../dataDisplay/icon/calendarIcon';
import type {Theme} from '../../identity/theme/theme';
import {getOverlayPortalContainer, overlayPortalZIndex as calendarPopoverZIndex} from '../../utils/overlayPortal';
import {InputLabel} from '../inputLabel/inputLabel';

export interface DatePickerFieldLabels {
  openCalendarLabel: string;
  previousMonthLabel: string;
  nextMonthLabel: string;
}

export interface DatePickerFieldProps {
  /** Controlled calendar date value (`DateValue` from `@internationalized/date`). */
  value: DateValue | null;
  onChange: (value: DateValue | null) => void;
  dataUieName: string;
  id?: string;
  label?: string;
  /** Used when no visible label is provided. */
  ariaLabel?: string;
  labels: DatePickerFieldLabels;
  locale?: string;
  markInvalid?: boolean;
  disabled?: boolean;
  /** Portal target for the calendar popover. Defaults to `document.body`. */
  popoverPortalContainer?: HTMLElement;
  popoverPlacement?: 'top' | 'bottom' | 'top start' | 'bottom start';
  minValue?: DateValue;
  maxValue?: DateValue;
  wrapperCSS?: CSSObject;
}

/** Date field: a click anywhere on it opens the calendar, the keyboard edits the day, month and year. */
export const DatePickerField: FunctionComponent<DatePickerFieldProps> = ({
  value,
  onChange,
  dataUieName,
  id,
  label,
  ariaLabel,
  labels,
  locale = 'de-DE',
  markInvalid = false,
  disabled = false,
  popoverPortalContainer,
  popoverPlacement = 'bottom start',
  minValue,
  maxValue,
  wrapperCSS = {},
}) => {
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const calendarButtonRef = useRef<HTMLButtonElement>(null);
  const labelId = isNonEmptyString(id) ? `${id}-label` : undefined;
  const portalContainer = popoverPortalContainer ?? getOverlayPortalContainer();

  if (disabled && isCalendarOpen) {
    setIsCalendarOpen(false);
  }

  const openCalendarOnPointerClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (disabled || event.detail === 0) {
      return;
    }

    calendarButtonRef.current?.focus();
    setIsCalendarOpen(true);
  };

  const getDateGroupStyles = useMemo(() => {
    return (theme: Theme) => {
      const styles = {...datePickerGroupStyles(theme), ...datePickerGroupFocusStyles(theme)};

      if (markInvalid) {
        return {...styles, ...datePickerGroupInvalidStyles(theme)};
      }

      if (disabled) {
        return {...styles, ...datePickerGroupDisabledStyles};
      }

      return styles;
    };
  }, [disabled, markInvalid]);

  return (
    <div
      css={(theme: Theme) => {
        return {
          marginBottom: markInvalid ? '2px' : '20px',
          ...datePickerWrapperStyles,
          '&:focus-within label': {
            color: theme.general.primaryColor,
          },
          ...wrapperCSS,
        };
      }}
      data-uie-name={dataUieName}
    >
      {isNonEmptyString(label) && (
        <InputLabel htmlFor={id} markInvalid={markInvalid} id={labelId}>
          {label}
        </InputLabel>
      )}

      <I18nProvider locale={locale}>
        <DatePicker
          id={id}
          aria-label={isNonEmptyString(label) ? undefined : ariaLabel}
          aria-labelledby={isNonEmptyString(label) ? labelId : undefined}
          value={value}
          onChange={onChange}
          isDisabled={disabled}
          minValue={minValue}
          maxValue={maxValue}
          isOpen={isCalendarOpen}
          onOpenChange={setIsCalendarOpen}
        >
          <Group css={getDateGroupStyles} onClickCapture={openCalendarOnPointerClick}>
            <DateInput css={dateInputStyles}>
              {segment => {
                return (
                  <DateSegment segment={segment} css={dateSegmentStyles}>
                    {segment.type === 'literal' ? '.' : segment.text}
                  </DateSegment>
                );
              }}
            </DateInput>
            <Button
              ref={calendarButtonRef}
              css={calendarButtonStyles}
              aria-label={labels.openCalendarLabel}
              isDisabled={disabled}
            >
              <CalendarIcon css={calendarIconStyles} aria-hidden="true" />
            </Button>
          </Group>
          <Popover
            css={calendarPopoverStyles}
            style={{zIndex: calendarPopoverZIndex}}
            placement={popoverPlacement}
            shouldFlip={false}
            offset={8}
            UNSTABLE_portalContainer={portalContainer}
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
    </div>
  );
};
