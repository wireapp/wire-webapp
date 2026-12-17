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

import {render} from '@testing-library/react';

import {THEME_ID} from '../../identity/theme/theme';
import {StyledApp} from '../../layout/styledApp/styledApp';
import {INPUT_CLASSNAME, Input} from './input';
import {describe, expect, it} from 'vitest';

describe('"Input"', () => {
  it('does not forward className to the native input', () => {
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.LIGHT}>
        <Input className="custom-input" />
      </StyledApp>,
    );

    const inputElement = getByRole('textbox');
    expect(inputElement.classList.contains(INPUT_CLASSNAME)).toBe(true);
    expect(inputElement.classList.contains('custom-input')).toBe(false);
  });
});
