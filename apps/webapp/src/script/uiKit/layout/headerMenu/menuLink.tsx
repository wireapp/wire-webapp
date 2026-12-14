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

import {DESKTOP_HEADER_SUB_MENU_CLASSNAME} from './headerSubMenu';

import type {Theme} from '../../identity/theme/theme';
import {type LinkProps, filterLinkProps, linkStyle} from '../../typography/link/link';
import {QueryKeys, media} from '../../utils/mediaQueries';
import {filterProps} from '../../utils/util';

export interface MenuLinkProps<T = HTMLAnchorElement> extends LinkProps<T> {
  button?: boolean;
}

export const menuLinkStyle: <T>(theme: Theme, props: MenuLinkProps<T>) => CSSObject = (
  theme,
  {
    bold = true,
    color = theme.general.color,
    fontSize = theme.fontSizes.extraSmall,
    textTransform = 'uppercase',
    button = false,
    ...props
  },
) => {
  return {
    ...linkStyle(theme, {bold, color, fontSize, textTransform, ...props}),
    [media[QueryKeys.DESKTOP]]: {
      '&:first-of-type': {
        marginLeft: 0,
      },
      '&:last-of-type': {
        marginRight: 0,
      },
      margin: '0 26px 0 10px',
      [`.${DESKTOP_HEADER_SUB_MENU_CLASSNAME} &`]: {
        '&:first-of-type': {
          marginLeft: '10px',
        },
        '&:last-of-type': {
          marginRight: '26px',
        },
      },
    },
    [media[QueryKeys.TABLET_DOWN]]: {
      border: 'none',
      fontSize: '2rem !important',
      fontWeight: 400,
      maxWidth: '480px',
      padding: '8px 24px',
      textTransform: 'none',
    },
    border: button ? '1px solid rgb(219, 226, 231)' : undefined,
    borderRadius: button ? '4px' : undefined,
    padding: button ? '10px 16px' : undefined,
  };
};

export const MENU_LINK_CLASSNAME = 'menu-link';

export const filterMenuLinkProps = (props: MenuLinkProps): Object => {
  return filterProps(filterLinkProps(props) as MenuLinkProps, ['button']);
};

export const MenuLink: FunctionComponent<MenuLinkProps> = ({children, ...props}) => {
  return (
    <a
      className={MENU_LINK_CLASSNAME}
      css={(theme: Theme) => {
        return menuLinkStyle(theme, props);
      }}
      {...filterMenuLinkProps(props)}
    >
      {children}
    </a>
  );
};
