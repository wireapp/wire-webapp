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

import {QueryKeys, media} from '../../utils/mediaQueries';
import {filterProps} from '../../utils/util';
import {GUTTER} from '../sizes/sizes';

export interface ColumnsProps<T = HTMLDivElement> extends React.HTMLProps<T> {
  query?: QueryKeys;
}

export const filterColumnsProps = (props: ColumnsProps): Object => {
  return filterProps(props, ['query']);
};

const columnsStyle: <T>(props: ColumnsProps<T>) => CSSObject = ({query = QueryKeys.MOBILE}) => {
  return {
    display: 'flex',
    marginLeft: `-${GUTTER}px`,
    [media[query]]: {flexDirection: 'column'},
  };
};

export const Columns: FunctionComponent<ColumnsProps> = props => {
  return <div css={columnsStyle(props)} {...filterColumnsProps(props)} />;
};

export type ColumnProps<T = HTMLDivElement> = React.HTMLProps<T>;

const columnStyle: <T>(props: ColumnProps<T>) => CSSObject = () => {
  return {
    display: 'block',
    flexBasis: '0',
    flexGrow: 1,
    flexShrink: 1,
    marginLeft: `${GUTTER}px`,
  };
};

export const Column: FunctionComponent<ColumnProps> = props => {
  return <div css={columnStyle(props)} {...props} />;
};
