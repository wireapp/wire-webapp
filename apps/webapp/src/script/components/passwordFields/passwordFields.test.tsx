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
 */

import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {toBeRequired, toHaveAttribute} from '@testing-library/jest-dom/matchers';

import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../util/test/translateForTest';

import {PasswordFields} from './passwordFields';

expect.extend({toBeRequired, toHaveAttribute} as unknown as Parameters<typeof expect.extend>[0]);

describe('PasswordFields', () => {
  it('renders required password inputs and forwards their changes', () => {
    const onPasswordValueChange = vi.fn();
    const onPasswordConfirmationChange = vi.fn();
    const passwordValueRef = {current: null};

    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordFields
          translate={translateForTest}
          passwordValue=""
          passwordValueRef={passwordValueRef}
          onPasswordValueChange={onPasswordValueChange}
          isPasswordInputMarkInvalid={false}
          passwordConfirmationValue=""
          onPasswordConfirmationChange={onPasswordConfirmationChange}
          isPasswordConfirmationMarkInvalid={false}
        />
      </StyledApp>,
    );

    const passwordInput = screen.getByLabelText(/modalGuestLinkJoinLabel/);
    const confirmationInput = screen.getByLabelText(/modalGuestLinkJoinConfirmLabel/);

    expect(passwordInput).toBeRequired();
    expect(confirmationInput).toBeRequired();
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(confirmationInput).toHaveAttribute('type', 'password');

    fireEvent.change(passwordInput, {target: {value: 'ValidPassword1!'}});
    fireEvent.change(confirmationInput, {target: {value: 'ValidPassword1!'}});

    expect(onPasswordValueChange).toHaveBeenCalledWith('ValidPassword1!');
    expect(onPasswordConfirmationChange).toHaveBeenCalledWith('ValidPassword1!');
  });

  it('can render optional password inputs', () => {
    render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordFields
          translate={translateForTest}
          required={false}
          passwordValue=""
          passwordValueRef={{current: null}}
          onPasswordValueChange={vi.fn()}
          isPasswordInputMarkInvalid={false}
          passwordConfirmationValue=""
          onPasswordConfirmationChange={vi.fn()}
          isPasswordConfirmationMarkInvalid={false}
        />
      </StyledApp>,
    );

    expect(screen.getByLabelText(/modalGuestLinkJoinLabel/)).not.toBeRequired();
    expect(screen.getByLabelText(/modalGuestLinkJoinConfirmLabel/)).not.toBeRequired();
  });

  it('shows the password error when the password input is marked invalid', () => {
    const {container} = render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        <PasswordFields
          translate={translateForTest}
          passwordValue="invalid"
          passwordValueRef={{current: null}}
          onPasswordValueChange={vi.fn()}
          isPasswordInputMarkInvalid
          passwordConfirmationValue="invalid"
          onPasswordConfirmationChange={vi.fn()}
          isPasswordConfirmationMarkInvalid={false}
        />
      </StyledApp>,
    );

    expect(container.querySelector('[data-uie-name="primary-modals-error-message"]')).not.toBeNull();
  });
});
