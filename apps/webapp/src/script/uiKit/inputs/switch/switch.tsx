/*
 * Wire
 * Copyright (C) 2020 Wire Swiss GmbH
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

import {forwardRef} from 'react';

import {useTheme} from '@emotion/react';
import {noop} from 'noop-esm';

import {inputStyles, labelStyles, loadingStyles, switchDotStyles, switchStyles, wrapperStyles} from './switch.styles';

import {Loading} from '../../dataDisplay/loading/loading';
import {COLOR} from '../../identity/colors/colors';
import {type Theme, THEME_ID} from '../../identity/theme/theme';
import type {InputProps} from '../input/input';

export interface SwitchProps<T = HTMLInputElement> extends Omit<InputProps<T>, 'onToggle'> {
  activatedColor?: string;
  activatedColorDark?: string;
  checked: boolean;
  deactivatedColor?: string;
  deactivatedColorDark?: string;
  disabled?: boolean;
  disabledColor?: string;
  disabledColorDark?: string;
  id?: string;
  loadingColor?: string;
  name?: string;
  onToggle: (isChecked: boolean) => void;
  showLoading?: boolean;
  dataUieName?: string;
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  (
    {
      id = Math.random().toString(),
      checked,
      onToggle = noop,
      showLoading,
      disabled,
      loadingColor = COLOR.BLUE,
      activatedColor,
      activatedColorDark,
      deactivatedColor,
      deactivatedColorDark,
      disabledColor,
      disabledColorDark,
      name,
      dataUieName,
    },
    ref,
  ) => {
    const theme = useTheme() as Theme;
    const isDarkTheme = theme?.themeId === THEME_ID.DARK;
    const switchTheme = theme?.Switch;

    const resolvedActivatedColor =
      (isDarkTheme ? (activatedColorDark ?? activatedColor) : activatedColor) ??
      switchTheme?.activatedColor ??
      COLOR.BLUE;
    const resolvedDeactivatedColor =
      (isDarkTheme ? (deactivatedColorDark ?? deactivatedColor) : deactivatedColor) ??
      switchTheme?.deactivatedColor ??
      '#d2d2d2';
    const resolvedDisabledColor =
      (isDarkTheme ? (disabledColorDark ?? disabledColor) : disabledColor) ?? switchTheme?.disabledColor;
    const isInteractionDisabled = Boolean(disabled === true || showLoading);
    const handleToggle = (nextChecked: boolean): void => {
      if (isInteractionDisabled) {
        return;
      }
      onToggle(nextChecked);
    };

    return (
      <div css={wrapperStyles}>
        <input
          ref={ref}
          id={id}
          checked={checked}
          disabled={isInteractionDisabled}
          name={name}
          onChange={event => {
            return handleToggle(event.target.checked);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleToggle(!(event.target as HTMLInputElement).checked);
            }
          }}
          type="checkbox"
          css={inputStyles}
          data-uie-name={dataUieName}
        />
        <label htmlFor={id} css={labelStyles(disabled === true, showLoading === true)}>
          <span
            css={switchStyles({
              disabled: disabled === true,
              showLoading: showLoading === true,
              checked,
              activatedColor: resolvedActivatedColor,
              deactivatedColor: resolvedDeactivatedColor,
              disabledColor: resolvedDisabledColor,
            })}
          />
          {showLoading === true ? (
            <Loading size={21} color={loadingColor} css={loadingStyles} />
          ) : (
            <span css={switchDotStyles(disabled === true, checked)} />
          )}
        </label>
      </div>
    );
  },
);

Switch.displayName = 'Switch';
