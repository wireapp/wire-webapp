/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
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

import {ReactElement, useState} from 'react';
import * as React from 'react';

import {CSSObject} from '@emotion/react';
import {isNonEmptyString} from '@sindresorhus/is';
import type {Property} from 'csstype';

import {ErrorIcon} from '../../dataDisplay/icon/errorIcon';
import {HideIcon} from '../../dataDisplay/icon/hideIcon';
import {ShowIcon} from '../../dataDisplay/icon/showIcon';
import type {Theme} from '../../identity/theme/theme';
import type {TextProps} from '../../typography/text/text';
import {filterProps} from '../../utils/util';
import {InputLabel} from '../inputLabel/inputLabel';

export interface InputProps<T = HTMLInputElement> extends TextProps<T> {
  label?: string;
  error?: ReactElement;
  markInvalid?: boolean;
  helperText?: string;
  placeholderTextTransform?: Property.TextTransform;
  wrapperCSS?: CSSObject;
  inputCSS?: CSSObject;
  startContent?: React.ReactNode;
  endContent?: React.ReactNode;
  showTogglePasswordLabel?: string;
  hideTogglePasswordLabel?: string;
}

export const inputStyle: <T>(theme: Theme, props: InputProps<T>, hasError?: boolean) => CSSObject = (
  theme,
  {markInvalid = false, placeholderTextTransform = 'none', disabled = false},
) => {
  const placeholderStyle = {
    color: theme.Input.placeholderColor,
    fontSize: theme.fontSizes.base,
    textTransform: placeholderTextTransform,
  };

  const defaultBoxShadow = `0 0 0 1px ${theme.Select.borderColor}`;
  const hoverBoxShadow = `0 0 0 1px ${theme.Input.borderHover}`;
  const activeBoxShadow = `0 0 0 1px ${theme.general.primaryColor}`;
  // The autocomplete box shadow is used as a workaround for the autofill background color
  // The value (24px) is hardcoded to match the input background
  const autocompleteBoxShadow = `0 0 0 24px ${theme.Input.backgroundAutocomplete} inset`;

  return {
    '&::-moz-placeholder': {
      ...placeholderStyle,
      opacity: 1,
    },
    '&::-ms-input-placeholder': {
      ...placeholderStyle,
    },
    '&::-webkit-input-placeholder': {
      ...placeholderStyle,
    },
    '&:hover': {
      boxShadow: disabled ? undefined : hoverBoxShadow,
    },
    '&:focus-visible, &:focus, &:active': {
      boxShadow: activeBoxShadow,
    },
    '&:invalid:not(:focus, :hover)': !markInvalid
      ? {
          boxShadow: defaultBoxShadow,
        }
      : {},
    '&:-webkit-autofill': {
      boxShadow: `${defaultBoxShadow}, ${autocompleteBoxShadow}`,
      '-webkit-text-fill-color': theme.general.color,
      '&:hover': {
        boxShadow: disabled ? undefined : `${hoverBoxShadow}, ${autocompleteBoxShadow}`,
      },
      '&:focus-visible, &:focus, &:active': {
        boxShadow: `${activeBoxShadow}, ${autocompleteBoxShadow}`,
      },
      '&:invalid:not(:focus, :hover)': !markInvalid
        ? {
            boxShadow: `${defaultBoxShadow}, ${autocompleteBoxShadow}`,
          }
        : {},
    },
    background: disabled ? theme.Input.backgroundColorDisabled : theme.Input.backgroundColor,
    border: 'none',
    borderRadius: '12px',
    boxShadow: markInvalid ? `0 0 0 1px ${theme.general.dangerColor}` : defaultBoxShadow,
    caretColor: theme.general.primaryColor,
    color: theme.general.color,
    fontWeight: 400,
    height: '48px',
    lineHeight: '1.5rem',
    outline: 'none',
    padding: '0 16px',
    width: '100%',
  };
};

export const INPUT_CLASSNAME = 'wireinput';
export const INPUT_GROUP = 'input-group';

const filterInputProps = (props: InputProps): Object => {
  return filterProps(props, ['className', 'markInvalid', 'placeholderTextTransform']);
};

const centerInputAction: CSSObject = {
  position: 'absolute',
  right: '16px',
  top: '50%',
  transform: 'translateY(-50%)',
};

export const Input = React.forwardRef<HTMLInputElement, InputProps<HTMLInputElement>>(
  (
    {type, label, error, helperText, startContent = null, endContent = null, inputCSS = {}, wrapperCSS = {}, ...props},
    ref,
  ) => {
    const [isPasswordVisible, setTogglePassword] = useState<boolean>(false);

    const hasError = !!Boolean(error);
    const isPasswordInput = type === 'password';
    const toggledPasswordType = isPasswordVisible ? 'text' : 'password';

    const toggleSetPassword = (): void => {
      return setTogglePassword(prevState => {
        return !prevState;
      });
    };

    const togglepasswordLabel = isPasswordVisible ? props.hideTogglePasswordLabel : props.showTogglePasswordLabel;

    return (
      <div
        className={INPUT_GROUP}
        css={(theme: Theme) => {
          return {
            marginBottom: hasError ? '2px' : '20px',
            width: '100%',
            '&:focus-within label': {
              color: theme.general.primaryColor,
            },
            ...wrapperCSS,
          };
        }}
      >
        {isNonEmptyString(label) ? (
          <InputLabel htmlFor={props.id} isRequired={props.required} markInvalid={props.markInvalid}>
            {label}
          </InputLabel>
        ) : null}

        <div css={{marginBottom: hasError ? '8px' : undefined, position: 'relative'}}>
          {startContent}

          <input
            className={INPUT_CLASSNAME}
            css={(theme: Theme) => {
              return {
                ...inputStyle(theme, props, hasError),
                ...inputCSS,
              };
            }}
            ref={ref}
            type={isPasswordInput ? toggledPasswordType : type}
            aria-required={props.required}
            {...filterInputProps(props)}
          />

          {endContent}

          {hasError && !isPasswordInput && (
            <ErrorIcon css={centerInputAction} width={16} height={16} aria-hidden="true" />
          )}

          {isPasswordInput && (
            <button
              type="button"
              data-uie-name={!isPasswordVisible ? 'do-show-password' : 'do-hide-password'}
              css={{...centerInputAction, background: 'transparent', border: 'none', cursor: 'pointer', padding: 0}}
              onClick={toggleSetPassword}
              title={togglepasswordLabel}
              aria-label={togglepasswordLabel}
              aria-controls={props.id}
              aria-expanded={isPasswordVisible}
            >
              {isPasswordVisible ? <ShowIcon /> : <HideIcon />}
            </button>
          )}
        </div>

        {!hasError && isNonEmptyString(helperText) ? (
          <p
            css={(theme: Theme) => {
              return {
                fontSize: theme.fontSizes.small,
                fontWeight: 400,
                color: theme.Input.placeholderColor,
                marginTop: 8,
              };
            }}
          >
            {helperText}
          </p>
        ) : null}

        {error}
      </div>
    );
  },
);
Input.displayName = 'Input';
