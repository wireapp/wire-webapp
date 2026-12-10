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

import * as React from 'react';
import {type FunctionComponent} from 'react';

import {CSSObject} from '@emotion/react';

import {COLOR} from '../../identity/colors/colors';
import {INPUT_CLASSNAME, INPUT_GROUP} from '../input/input';
import {INPUT_SUBMIT_COMBO_CLASSNAME} from '../inputSubmitCombo/inputSubmitCombo';

export type InputBlockProps<T = HTMLDivElement> = React.HTMLProps<T>;

const inputBlockStyle: (props: InputBlockProps) => CSSObject = () => {
  return {
    backgroundColor: COLOR.GRAY_LIGHTEN_88,
    borderRadius: '4px',
    boxShadow: `inset 16px 16px 0 ${COLOR.WHITE}, inset -16px -16px 0 ${COLOR.WHITE}`,
    marginBottom: '16px',
    [`.${INPUT_CLASSNAME}, .${INPUT_SUBMIT_COMBO_CLASSNAME}`]: {
      marginBottom: '1px !important',
      marginTop: '0 !important',
    },
    [`.${INPUT_GROUP}`]: {
      marginBottom: 0,
    },
  };
};

export const InputBlock: FunctionComponent<InputBlockProps> = props => {
  return <div css={inputBlockStyle(props)} {...props} />;
};
