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
import {type LinkProps, linkStyle} from '../link/link';
import {type TextProps, filterTextProps, textStyle} from '../text/text';

export interface LabelProps<T = HTMLSpanElement> extends TextProps<T> {
  markInvalid?: boolean;
}

const labelStyle: <T>(theme: Theme, props: LabelProps<T>) => CSSObject = (
  theme,
  {markInvalid, bold = false, color = theme.general.color, fontSize = theme.fontSizes.small, ...props},
) => {
  return {
    ...textStyle(theme, {bold, color, fontSize, ...props}),
    '&:focus-within': {
      color: COLOR.BLUE,
    },
    color: markInvalid === true ? COLOR.RED : 'initial',
    width: '100%',
  };
};

export const Label: FunctionComponent<LabelProps> = props => {
  return (
    // eslint-disable-next-line jsx-a11y/label-has-associated-control
    <label
      css={(theme: Theme) => {
        return labelStyle(theme, props);
      }}
      {...filterTextProps(props)}
    />
  );
};

export type LabelLinkProps<T = HTMLAnchorElement> = LinkProps<T>;

const labelLinkStyle: <T>(theme: Theme, props: LabelLinkProps<T>) => CSSObject = (
  theme,
  {fontSize = theme.fontSizes.small, ...props},
) => {
  return {
    ...linkStyle(theme, {fontSize, ...props}),
  };
};

export const LabelLink: FunctionComponent<LabelProps<HTMLAnchorElement>> = ({children, ...props}) => {
  return (
    <a
      css={(theme: Theme) => {
        return labelLinkStyle(theme, props);
      }}
      {...filterTextProps(props)}
    >
      {children}
    </a>
  );
};
