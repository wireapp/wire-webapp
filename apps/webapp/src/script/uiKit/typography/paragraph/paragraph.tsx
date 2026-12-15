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

import type {Theme} from '../../identity/theme/theme';
import {media, QueryKeys} from '../../utils/mediaQueries';
import {filterTextProps, type TextProps, textStyle} from '../text/text';

export type ParagraphProps<T = HTMLParagraphElement> = TextProps<T>;

export const paragraphStyle: <T>(theme: Theme, props: ParagraphProps<T>) => CSSObject = (
  theme,
  {block = true, ...props},
) => {
  return {
    ...textStyle(theme, {block, ...props}),
    marginBottom: '16px',
    marginTop: 0,
  };
};

export const Paragraph: FunctionComponent<ParagraphProps> = props => {
  return (
    <p
      css={theme => {
        return paragraphStyle(theme, props);
      }}
      {...filterTextProps(props)}
    />
  );
};

export type LeadProps<T = HTMLParagraphElement> = TextProps<T>;

export const leadStyle: <T>(theme: Theme, props: LeadProps<T>) => CSSObject = (
  theme,
  {block = true, center = true, fontSize = theme.fontSizes.extraLarge, ...props},
) => {
  return {
    ...textStyle(theme, {block, center, fontSize, ...props}),
    marginBottom: '56px',
    marginTop: 0,
    [media[QueryKeys.MOBILE]]: {
      fontSize: '1.125rem',
    },
  };
};

export const Lead: FunctionComponent<LeadProps> = props => {
  return (
    <p
      css={theme => {
        return leadStyle(theme as Theme, props);
      }}
      {...filterTextProps(props)}
    />
  );
};
