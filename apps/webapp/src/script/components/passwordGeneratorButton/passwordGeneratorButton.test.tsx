/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import '../../../../test/vitest/reactTestSetup';

import {act} from 'react';
import {render} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';

import {translateForTest} from '../../util/test/translateForTest';

import {PasswordGeneratorButton} from './passwordGeneratorButton';

describe('PasswordGeneratorButton', () => {
  it('calls onGeneratePassword prop with a random password when clicked', () => {
    const onGeneratePasswordMock = vi.fn();
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordGeneratorButton translate={translateForTest} onGeneratePassword={onGeneratePasswordMock} />
      </StyledApp>,
    );
    const generatePasswordButton = getByRole('button', {name: translateForTest('generatePassword')});

    act(() => {
      generatePasswordButton.click();
    });

    expect(onGeneratePasswordMock).toHaveBeenCalledTimes(1);
    expect(onGeneratePasswordMock).toHaveBeenCalledWith(expect.any(String));
  });

  it('calls onGeneratePassword prop with a random password with 15 charachters when clicked', () => {
    const onGeneratePasswordMock = vi.fn();
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordGeneratorButton
          translate={translateForTest}
          passwordLength={15}
          onGeneratePassword={onGeneratePasswordMock}
        />
      </StyledApp>,
    );
    const generatePasswordButton = getByRole('button', {name: translateForTest('generatePassword')});

    act(() => {
      generatePasswordButton.click();
    });

    expect(onGeneratePasswordMock).toHaveBeenCalledTimes(1);
    expect(onGeneratePasswordMock).toHaveBeenCalledWith(expect.stringMatching(/^.{15}$/));
  });

  it('displays a shield icon next to the button label', () => {
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordGeneratorButton translate={translateForTest} onGeneratePassword={vi.fn()} />
      </StyledApp>,
    );
    const generatePasswordButton = getByRole('button', {name: translateForTest('generatePassword')});
    const shieldIcon = generatePasswordButton.querySelector('[data-uie-name="generate-password-icon"]');
    expect(shieldIcon).toBeTruthy();
  });

  it('uses the onGeneratePassword prop to generate a new password each time the button is clicked', () => {
    const onGeneratePasswordMock = vi.fn();
    const {getByRole} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordGeneratorButton translate={translateForTest} onGeneratePassword={onGeneratePasswordMock} />
      </StyledApp>,
    );
    const generatePasswordButton = getByRole('button', {name: translateForTest('generatePassword')});

    act(() => {
      generatePasswordButton.click();
    });

    const firstPassword = onGeneratePasswordMock.mock.calls[0][0];
    onGeneratePasswordMock.mockClear();

    act(() => {
      generatePasswordButton.click();
    });

    const secondPassword = onGeneratePasswordMock.mock.calls[0][0];

    expect(firstPassword).not.toBe(secondPassword);
  });
});
