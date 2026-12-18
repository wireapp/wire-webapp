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

import '../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';
import {parseDate} from '@internationalized/date';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, type Mock, vi} from 'vitest';

import {DatePickerField} from './datePickerField';

import {THEME_ID} from '../../identity/theme/theme';
import {StyledApp} from '../../layout/styledApp/styledApp';

const renderDatePickerField = ({
  disabled = false,
  onChange = vi.fn(),
}: {
  readonly disabled?: boolean;
  readonly onChange?: Mock;
} = {}): void => {
  render(
    <StyledApp themeId={THEME_ID.LIGHT}>
      <DatePickerField
        dataUieName="date-picker-field"
        label="Date"
        id="date-picker-field"
        value={parseDate('2026-12-15')}
        onChange={onChange}
        labels={{
          openCalendarLabel: 'Open calendar',
          previousMonthLabel: 'Previous month',
          nextMonthLabel: 'Next month',
        }}
        locale="en-US"
        disabled={disabled}
      />
    </StyledApp>,
  );
};

describe('DatePickerField', () => {
  it.each([
    {segment: 'day', name: /day/i},
    {segment: 'month', name: /month/i},
    {segment: 'year', name: /year/i},
  ])('opens the calendar when the $segment segment is clicked', async ({name}) => {
    const user = userEvent.setup();
    renderDatePickerField();

    await user.click(screen.getByRole('spinbutton', {name}));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('opens the calendar when the empty space of the field is clicked', async () => {
    const user = userEvent.setup();
    renderDatePickerField();

    await user.click(screen.getByRole('group', {name: 'Date'}));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('opens the calendar from the calendar button with the keyboard', async () => {
    const user = userEvent.setup();
    renderDatePickerField();

    act(() => {
      screen.getByRole('button', {name: /Open calendar/}).focus();
    });
    await user.keyboard('{Enter}');

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes the calendar, reports the picked date and returns focus to the calendar button', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDatePickerField({onChange});

    await user.click(screen.getByRole('spinbutton', {name: /year/i}));
    await user.click(screen.getByRole('button', {name: /Wednesday, December 16, 2026/}));

    expect(onChange).toHaveBeenCalledWith(parseDate('2026-12-16'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', {name: /Open calendar/})).toHaveFocus();
    });
  });

  it('keeps keyboard editing of a segment without opening the calendar', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDatePickerField({onChange});

    await user.tab();
    await user.keyboard('{ArrowDown}');

    expect(onChange).toHaveBeenCalledWith(parseDate('2026-11-15'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a screen reader activation of a segment on the segment', () => {
    renderDatePickerField();

    fireEvent.click(screen.getByRole('spinbutton', {name: /day/i}));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not open the calendar when the field is disabled', async () => {
    const user = userEvent.setup();
    renderDatePickerField({disabled: true});

    await user.click(screen.getByRole('spinbutton', {name: /day/i}));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
