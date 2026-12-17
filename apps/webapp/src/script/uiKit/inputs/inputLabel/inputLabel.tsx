/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {FC, ReactNode} from 'react';

import {CSSObject} from '@emotion/react';

import {COLOR_V2} from '../../identity/colorsV2/colorsV2';
import type {Theme} from '../../identity/theme/theme';

export interface InputLabelProps {
  children: ReactNode | string;
  className?: string;
  htmlFor?: string;
  id?: string;
  markInvalid?: boolean;
  isRequired?: boolean;
  labelCSS?: CSSObject;
}

const InputLabel: FC<InputLabelProps> = ({htmlFor, id, markInvalid, isRequired, children, labelCSS, ...props}) => {
  return (
    <label
      htmlFor={htmlFor}
      id={id}
      css={(theme: Theme) => {
        return {
          fontSize: theme.fontSizes.medium,
          fontWeight: 400,
          lineHeight: '1rem',
          color: markInvalid === true ? COLOR_V2.RED_LIGHT_500 : theme.Input.labelColor,
          marginBottom: '2px',
          display: 'block',
          ...labelCSS,
        };
      }}
      {...props}
    >
      {children}

      {isRequired === true && (
        <span
          css={(theme: Theme) => {
            return {fontSize: theme.fontSizes.base, marginLeft: '4px', color: COLOR_V2.RED_LIGHT_500};
          }}
        >
          *
        </span>
      )}
    </label>
  );
};

export {InputLabel};
