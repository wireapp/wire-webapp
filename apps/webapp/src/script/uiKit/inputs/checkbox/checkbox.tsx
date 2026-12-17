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

import {useId, type FunctionComponent} from 'react';
import * as React from 'react';

import type {Theme} from '../../identity/theme/theme';
import {Text, type TextProps, textStyle} from '../../typography/text/text';
import {INPUT_CLASSNAME, type InputProps} from '../input/input';

const disabledCheckboxOpacity = 0.56;

export interface StyledLabelProps<T = HTMLLabelElement> extends React.HTMLProps<T> {
  disabled?: boolean;
  markInvalid?: boolean;
  aligncenter?: boolean;
  labelBeforeCheckbox?: boolean;
  checkboxSize?: 'small' | 'regular';
}

const StyledLabel: FunctionComponent<StyledLabelProps> = ({
  disabled,
  markInvalid,
  aligncenter = false,
  labelBeforeCheckbox = false,
  checkboxSize = 'regular',
  children,
  ...props
}) => {
  return (
    <label
      css={(theme: Theme) => {
        return {
          [`.${INPUT_CLASSNAME}:checked + &::before`]: {
            background: `${disabled === true ? theme.Checkbox.disablecheckedBgColor : theme.general.primaryColor}`,
            borderColor: disabled === true ? theme.Checkbox.disablecheckedBgColor : theme.general.primaryColor,
          },
          [`.${INPUT_CLASSNAME}:checked + & > svg`]: {
            fill: theme.general.backgroundColor,
          },
          [`.${INPUT_CLASSNAME} + & > svg`]: {
            fill: 'none',
            position: 'absolute',
            top: '50%',
            transform: 'translateY(-50%)',
            width: checkboxSize === 'small' ? '0.6875rem' : '0.9375rem',
            height: checkboxSize === 'small' ? '0.5625rem' : '0.8125rem',
            ...(labelBeforeCheckbox
              ? {
                  right: '11px',
                }
              : {
                  left: '0.21875rem',
                }),
          },
          ...(disabled !== true && {
            [`.${INPUT_CLASSNAME}:hover + &::before`]: {
              borderColor: theme.general.primaryColor,
            },
          }),
          [`.${INPUT_CLASSNAME} + &::before`]: {
            background: disabled === true ? theme.Checkbox.disableBgColor : theme.Checkbox.background,
            ...(disabled !== true
              ? {
                  border:
                    markInvalid === true
                      ? `2px solid ${theme.Checkbox.invalidBorderColor}`
                      : `2px solid ${theme.Checkbox.border}`,
                }
              : {
                  border: `2px solid ${theme.Checkbox.disableBorderColor}`,
                }),
            borderRadius: '3px',
            boxSizing: 'border-box',
            content: '""',
            display: 'inline-block',
            minWidth: checkboxSize === 'small' ? '1.125rem' : '1.375rem',
            height: checkboxSize === 'small' ? '1.125rem' : '1.375rem',
            lineHeight: '1.4rem',
            margin: '0 8px 0 0px',
            color: theme.general.color,
          },
          ...(labelBeforeCheckbox && {
            flexDirection: 'row-reverse',
            justifyContent: 'space-between',
          }),
          alignItems: 'center',
          position: 'relative',
          margin: checkboxSize === 'small' ? '0 0 0 -12px' : '0 0 0 -16px',
          width: aligncenter ? 'auto' : '100%',
          lineHeight: '1.4rem',
          display: 'flex',
          opacity: disabled === true ? disabledCheckboxOpacity : 1,
          cursor: disabled === true ? 'not-allowed' : 'pointer',
          borderRadius: '4px',
        };
      }}
      {...props}
    >
      {children}
      <svg width="15" height="13" viewBox="0 0 16 13" xmlns="http://www.w3.org/2000/svg">
        <path d="M5.65685 12.0711L15.9842 1.62738L14.57 0.213167L5.65685 9.24264L1.41421 5L0 6.41421L5.65685 12.0711Z" />
      </svg>
    </label>
  );
};

export interface CheckboxProps<T = HTMLInputElement> extends InputProps<T> {
  id?: string;
  aligncenter?: boolean;
  checkboxSize?: 'small' | 'regular';
  labelBeforeCheckbox?: boolean;
  outlineOffset?: string;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      id,
      children,
      style,
      disabled,
      wrapperCSS = {},
      markInvalid,
      aligncenter,
      checkboxSize = 'regular',
      labelBeforeCheckbox,
      outlineOffset = '0.4rem',
      ...props
    },
    ref,
  ) => {
    const inputId = useId();

    return (
      <div
        css={(theme: Theme) => {
          return {
            alignItems: 'center',
            display: 'flex',
            justifyContent: 'flex-start',
            position: 'relative',
            left: '-0.3rem',
            [`.${INPUT_CLASSNAME}:focus-visible + label`]: {
              outline: `1px solid ${theme.general.primaryColor}`,
              outlineOffset: outlineOffset,
            },
            ...wrapperCSS,
          };
        }}
        style={style}
      >
        <input
          type="checkbox"
          id={id ?? inputId}
          style={{
            height: checkboxSize === 'small' ? '1.125rem' : '1.375rem',
            marginBottom: '0',
            opacity: 0,
            width: checkboxSize === 'small' ? '1.125rem' : '1.375rem',
            cursor: disabled === true ? 'not-allowed' : 'pointer',
          }}
          disabled={disabled}
          ref={ref}
          className={INPUT_CLASSNAME}
          {...props}
        />

        <StyledLabel
          htmlFor={id ?? inputId}
          disabled={disabled}
          markInvalid={markInvalid}
          aligncenter={aligncenter}
          checkboxSize={checkboxSize}
          labelBeforeCheckbox={labelBeforeCheckbox}
        >
          {children}
        </StyledLabel>
      </div>
    );
  },
);
Checkbox.displayName = 'Checkbox';

export type CheckboxLabelProps<T = HTMLSpanElement> = TextProps<T>;

export const CheckboxLabel: FunctionComponent<CheckboxLabelProps> = ({...props}) => {
  return (
    <Text
      css={(theme: Theme) => {
        return {
          ...textStyle(theme, {
            ...props,
          }),
        };
      }}
      {...props}
    />
  );
};
