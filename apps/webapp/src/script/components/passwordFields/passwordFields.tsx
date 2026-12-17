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

import {useRef, type FunctionComponent} from 'react';

import {clearButtonStyles, errorMessageStyles, passwordInputStyles} from './passwordFields.styles';

import {getNewPasswordPattern} from '../../commons/util/validationUtil';
import {Config} from '../../config';
import {ErrorMessage} from '../../uiKit/inputs/errorMessage/errorMessage';
import {Input} from '../../uiKit/inputs/input/input';
import type {Translate} from '../../util/localizerUtil/translationTypes';

export interface PasswordFieldsProps {
  readonly translate: Translate;
  required?: boolean;
  passwordError?: React.ReactNode;
  passwordConfirmationError?: React.ReactNode;
  passwordValue: string;
  passwordValueRef: React.RefObject<HTMLInputElement | null>;
  onPasswordValueChange: (value: string) => void;
  isPasswordInputMarkInvalid: boolean;
  passwordConfirmationValue: string;
  onPasswordConfirmationChange: (value: string) => void;
  isPasswordConfirmationMarkInvalid: boolean;
}

export const PasswordFields: FunctionComponent<PasswordFieldsProps> = ({
  translate,
  required = true,
  passwordError,
  passwordConfirmationError,
  passwordValue,
  passwordValueRef,
  onPasswordValueChange,
  isPasswordInputMarkInvalid,
  passwordConfirmationValue,
  onPasswordConfirmationChange,
  isPasswordConfirmationMarkInvalid,
}: PasswordFieldsProps) => {
  const confirmationRef = useRef<HTMLInputElement>(null);
  const clearButton = (
    value: string,
    onClear: () => void,
    input: React.RefObject<HTMLInputElement | null>,
  ): React.ReactNode => {
    return value.length > 0 ? (
      <button
        type="button"
        aria-label={translate('password.clear')}
        onClick={() => {
          onClear();
          input.current?.focus();
        }}
        css={clearButtonStyles}
      >
        ×
      </button>
    ) : null;
  };
  return (
    <>
      <Input
        name="guest-link-password"
        data-uie-name="guest-link-password"
        required={required}
        placeholder={translate('modalGuestLinkJoinPlaceholder')}
        label={translate('modalGuestLinkJoinLabel')}
        helperText={translate('modalGuestLinkJoinHelperText', {
          minPasswordLength: Config.getConfig().MINIMUM_PASSWORD_LENGTH.toString(),
        })}
        id="modal_pswd"
        className="modal__input"
        type="password"
        showTogglePasswordLabel={translate('showTogglePasswordLabel')}
        hideTogglePasswordLabel={translate('hideTogglePasswordLabel')}
        autoComplete="new-password"
        value={passwordValue}
        inputCSS={passwordInputStyles}
        endContent={clearButton(
          passwordValue,
          () => {
            return onPasswordValueChange('');
          },
          passwordValueRef,
        )}
        ref={passwordValueRef}
        onChange={event => {
          return onPasswordValueChange(event.currentTarget.value);
        }}
        pattern={getNewPasswordPattern(Config.getConfig().NEW_PASSWORD_MINIMUM_LENGTH)}
        markInvalid={isPasswordInputMarkInvalid}
        error={
          isPasswordInputMarkInvalid ? (
            <PasswordFieldsErrorMessage translate={translate} message={passwordError} />
          ) : undefined
        }
      />
      <Input
        name="guest-link-password-confirm"
        data-uie-name="guest-link-password-confirm"
        required={required}
        placeholder={translate('modalGuestLinkJoinConfirmPlaceholder')}
        label={translate('modalGuestLinkJoinConfirmLabel')}
        className="modal__input"
        type="password"
        showTogglePasswordLabel={translate('showTogglePasswordLabel')}
        hideTogglePasswordLabel={translate('hideTogglePasswordLabel')}
        id="modal_pswd_confirmation"
        autoComplete="new-password"
        value={passwordConfirmationValue}
        inputCSS={passwordInputStyles}
        endContent={clearButton(
          passwordConfirmationValue,
          () => {
            return onPasswordConfirmationChange('');
          },
          confirmationRef,
        )}
        ref={confirmationRef}
        onChange={event => {
          return onPasswordConfirmationChange(event.currentTarget.value);
        }}
        markInvalid={isPasswordConfirmationMarkInvalid}
        error={
          isPasswordConfirmationMarkInvalid ? (
            <PasswordFieldsErrorMessage translate={translate} message={passwordConfirmationError} />
          ) : undefined
        }
      />
    </>
  );
};

const PasswordFieldsErrorMessage: FunctionComponent<{
  translate: PasswordFieldsProps['translate'];
  message?: React.ReactNode;
}> = ({translate, message}: {translate: PasswordFieldsProps['translate']; message?: React.ReactNode}) => {
  return (
    <ErrorMessage data-uie-name="primary-modals-error-message" css={errorMessageStyles}>
      {message ??
        translate('modalGuestLinkJoinHelperText', {
          minPasswordLength: Config.getConfig().MINIMUM_PASSWORD_LENGTH.toString(),
        })}
    </ErrorMessage>
  );
};
