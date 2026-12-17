/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/reactTestSetup';

import '@testing-library/jest-dom/vitest';
import {fireEvent, render, screen} from '@testing-library/react';

import {Checkbox} from './checkbox';

import {THEME_ID} from '../../identity/theme/theme';
import {StyledApp} from '../../layout/styledApp/styledApp';
import {describe, expect, it} from 'vitest';

type ComputedDimensions = {
  readonly width: string;
  readonly height: string;
};

function getComputedDimensions(width: string, height: string): ComputedDimensions {
  const referenceElement = document.createElement('div');
  referenceElement.style.width = width;
  referenceElement.style.height = height;
  document.body.appendChild(referenceElement);

  try {
    const computedStyles = window.getComputedStyle(referenceElement);

    return {width: computedStyles.width, height: computedStyles.height};
  } finally {
    referenceElement.remove();
  }
}

//TODO: - create custom render for UI-Kit with a styledapp wrapper(SQSERVICES-1672)
describe('account creation terms and conditions checkbox', () => {
  it('is checked and unchecked', () => {
    const {getByTestId} = render(
      <StyledApp themeId={THEME_ID.LIGHT}>
        <Checkbox id="1" data-testid="do-terms"></Checkbox>
      </StyledApp>,
    );
    const checkbox = getByTestId('do-terms');
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
  });
});

describe('checkbox sizing', () => {
  it.each([THEME_ID.LIGHT, THEME_ID.DARK])('scales the selection box and checkmark in the %s theme', themeId => {
    render(
      <StyledApp themeId={themeId}>
        <Checkbox checkboxSize="small" aria-label="Select item" />
        <Checkbox aria-label="Regular checkbox" />
      </StyledApp>,
    );

    const checkbox = screen.getByRole('checkbox', {name: 'Select item'});
    const checkmark = checkbox.nextElementSibling?.querySelector('svg');
    const regularCheckbox = screen.getByRole('checkbox', {name: 'Regular checkbox'});
    const regularCheckmark = regularCheckbox.nextElementSibling?.querySelector('svg');

    expect(checkbox).toHaveStyle(getComputedDimensions('1.125rem', '1.125rem'));
    expect(checkmark).toHaveStyle(getComputedDimensions('0.6875rem', '0.5625rem'));
    expect(regularCheckbox).toHaveStyle(getComputedDimensions('1.375rem', '1.375rem'));
    expect(regularCheckmark).toHaveStyle(getComputedDimensions('0.9375rem', '0.8125rem'));
  });
});
