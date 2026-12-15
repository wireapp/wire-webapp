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

import {Loading} from '../../dataDisplay/loading/loading';
import {COLOR} from '../../identity/colors/colors';
import type {Theme} from '../../identity/theme/theme';
import {filterTextProps} from '../../typography/text/text';
import {filterProps} from '../../utils/util';
import type {ButtonProps} from '../button/button';
import {buttonStyle} from '../button/button.styles';

export const buttonLinkStyle: (theme: Theme, props: ButtonProps<HTMLAnchorElement>) => CSSObject = (theme, props) => {
  return {
    ...buttonStyle(theme, props),
    display: 'inline-flex !important',
  };
};

const filterButtonLinkProps = (props: ButtonProps<HTMLAnchorElement>): Object => {
  return filterProps(filterTextProps(props) as ButtonProps<HTMLAnchorElement>, [
    'backgroundColor',
    'disabled',
    'noCapital',
  ]);
};

export const ButtonLink: FunctionComponent<ButtonProps<HTMLAnchorElement>> = ({
  children,
  showLoading,
  loadingColor = COLOR.WHITE,
  ...props
}) => {
  return (
    <a
      css={(theme: Theme) => {
        return buttonLinkStyle(theme, props);
      }}
      {...filterButtonLinkProps(props)}
    >
      {showLoading === true ? (
        <Loading size={30} color={loadingColor} style={{display: 'flex', margin: 'auto'}} />
      ) : (
        children
      )}
    </a>
  );
};
