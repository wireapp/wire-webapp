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

import type {TextProps} from '../../typography/text/text';
import {filterProps} from '../../utils/util';
import {contentStyle} from '../content/content';

const openMenuStackingOrder = 10000;

export interface MenuContentProps<T = HTMLDivElement> extends TextProps<T> {
  open?: boolean;
}

export const menuContentStyle: <T>(props: MenuContentProps<T>) => CSSObject = props => {
  return {
    ...contentStyle(props),
    alignItems: 'center',
    display: 'grid',
    gridColumnGap: '8px',
    gridTemplateColumns: '1fr auto 1fr',
    height: '64px',
    justifyContent: 'space-between',
    left: props.open === true ? 0 : undefined,
    position: props.open === true ? 'fixed' : undefined,
    width: props.open === true ? '100%' : undefined,
    zIndex: props.open === true ? openMenuStackingOrder : undefined,
  };
};

const filterMenuContentProps = (props: MenuContentProps): Object => {
  return filterProps(props, ['open']);
};

export const MenuContent: FunctionComponent<MenuContentProps> = props => {
  return <div css={menuContentStyle(props)} {...filterMenuContentProps(props)} />;
};
