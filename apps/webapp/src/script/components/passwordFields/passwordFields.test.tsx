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

import {translate as translateForRootContext} from '../../util/localizerUtil/translate';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';

import '@testing-library/jest-dom/vitest';

import '../../../../test/vitest/intersectionObserverTestSetup';

import 'core-js/full/reflect';

import '../../util/test/mock/wireEnvMock';

import '../../../../test/vitest/reactTestSetup';
import '../../../../test/vitest/testIdAttributeTestSetup';

import {type JSX, useRef, useState} from 'react';

import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {toBeRequired, toHaveAttribute} from '@testing-library/jest-dom/matchers';

import {THEME_ID} from '../../uiKit/identity/theme/theme';
import {StyledApp} from '../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../util/test/translateForTest';

import {PasswordFields} from './passwordFields';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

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
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');
    expect(confirmationInput).toHaveAttribute('autocomplete', 'new-password');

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

  it('keeps clear buttons in optional meeting password fields', () => {
    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <PasswordFields
              translate={translateForTest}
              required={false}
              passwordValue="secret"
              passwordValueRef={{current: null}}
              onPasswordValueChange={vi.fn()}
              isPasswordInputMarkInvalid={false}
              passwordConfirmationValue="secret"
              onPasswordConfirmationChange={vi.fn()}
              isPasswordConfirmationMarkInvalid={false}
            />
          ),
        })}
      </ThemeProvider>,
    );

    expect(screen.getAllByRole('button', {name: 'password.clear'})).toHaveLength(2);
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

  it('clears each populated meeting password field independently', () => {
    const onPasswordValueChange = vi.fn();
    const onPasswordConfirmationChange = vi.fn();
    render(
      <ThemeProvider>
        {defaultTranslateRootProviderWrapper({
          children: (
            <PasswordFields
              translate={translateForTest}
              passwordValue="secret"
              passwordValueRef={{current: null}}
              onPasswordValueChange={onPasswordValueChange}
              isPasswordInputMarkInvalid={false}
              passwordConfirmationValue="secret"
              onPasswordConfirmationChange={onPasswordConfirmationChange}
              isPasswordConfirmationMarkInvalid={false}
            />
          ),
        })}
      </ThemeProvider>,
    );

    const clearButtons = screen.getAllByRole('button', {name: 'password.clear'});
    expect(clearButtons).toHaveLength(2);
    fireEvent.click(clearButtons[0]);
    expect(onPasswordValueChange).toHaveBeenCalledWith('');
    expect(screen.getByTestId('guest-link-password')).toHaveFocus();
    fireEvent.click(clearButtons[1]);
    expect(onPasswordConfirmationChange).toHaveBeenCalledWith('');
    expect(screen.getByTestId('guest-link-password-confirm')).toHaveFocus();
  });

  it('returns focus to each input when clearing removes its button', () => {
    const ControlledFields = (): JSX.Element => {
      const [password, setPassword] = useState('secret');
      const [confirmation, setConfirmation] = useState('secret');
      const passwordRef = useRef<HTMLInputElement>(null);
      return (
        <PasswordFields
          translate={translateForTest}
          passwordValue={password}
          passwordValueRef={passwordRef}
          onPasswordValueChange={setPassword}
          isPasswordInputMarkInvalid={false}
          passwordConfirmationValue={confirmation}
          onPasswordConfirmationChange={setConfirmation}
          isPasswordConfirmationMarkInvalid={false}
        />
      );
    };
    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <ControlledFields />})}</ThemeProvider>);

    fireEvent.click(screen.getAllByRole('button', {name: 'password.clear'})[0]);
    expect(screen.getByTestId('guest-link-password')).toHaveFocus();
    expect(screen.getAllByRole('button', {name: 'password.clear'})).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', {name: 'password.clear'}));
    expect(screen.getByTestId('guest-link-password-confirm')).toHaveFocus();
    expect(screen.queryByRole('button', {name: 'password.clear'})).not.toBeInTheDocument();
  });
});
