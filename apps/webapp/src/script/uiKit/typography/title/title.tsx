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

import {CSSObject} from '@emotion/react';

import {COLOR} from '../../identity/colors/colors';
import type {Theme} from '../../identity/theme/theme';
import {type TextProps, filterTextProps, textStyle} from '../text/text';

export type TitleProps<T = HTMLDivElement> = TextProps<T>;

const titleStyle: <T>(theme: Theme, props: TitleProps<T>) => CSSObject = (
  theme,
  {block = true, center = true, fontSize = ' 2rem', color = COLOR.GRAY, bold = true, ...props},
) => {
  return {
    ...textStyle(theme, {block, bold, center, color, fontSize, ...props}),
    marginBottom: '8px',
  };
};

export const Title: FunctionComponent<TitleProps> = props => {
  return (
    <div
      css={(theme: Theme) => {
        return titleStyle(theme, props);
      }}
      {...filterTextProps(props)}
    />
  );
};
