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

import type {FunctionComponent} from 'react';

import {COLOR_V2} from '../../identity/colorsV2/colorsV2';
import type {Theme} from '../../identity/theme/theme';
import {INPUT_CLASSNAME, INPUT_GROUP, type InputProps, inputStyle} from '../input/input';

export type InputSubmitComboProps<T = HTMLDivElement> = InputProps<T>;

export const INPUT_SUBMIT_COMBO_CLASSNAME = 'inputSubmitCombo';

export const InputSubmitCombo: FunctionComponent<InputSubmitComboProps> = ({children, ...props}) => {
  return (
    <div
      className={INPUT_SUBMIT_COMBO_CLASSNAME}
      css={(theme: Theme) => {
        return {
          ...inputStyle(theme, props),
          '&:focus-within': {
            boxShadow: `0 0 0 1px ${COLOR_V2.BLUE}`,
          },
          [`.${INPUT_GROUP}`]: {
            flexGrow: 1,
          },
          [`.${INPUT_CLASSNAME}`]: {
            '&:focus, &:invalid:not(:focus)': {
              boxShadow: 'none',
            },
            boxShadow: 'none',
            margin: '0 8px 0 0',
            padding: '0 0 0 16px',
          },
          alignItems: 'center',
          display: 'flex',
          height: '49px', // needs a bit more space to not overlap with the `boxShadow` from `:focus`
          justifyContent: 'space-between',
          marginBottom: '4px',
          paddingLeft: 0,
        };
      }}
      {...props}
    >
      {children}
    </div>
  );
};
