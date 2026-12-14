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

import {WIDTH} from '../layout/sizes/sizes';

export enum QueryKeys {
  DESKTOP = 'desktop',
  DESKTOP_XL = 'desktopXL',
  MOBILE = 'mobile',
  MOBILE_DOWN = 'mobileDown',
  MOBILE_UP = 'mobileUp',
  TABLET = 'tablet',
  TABLET_DOWN = 'tabletDown',
  TABLET_SM_DOWN = 'tabletSMDown',
  TABLET_UP = 'tabletUp',
}

export type QueryMap = Record<QueryKeys, string>;

export const QUERY: QueryMap = {
  [QueryKeys.DESKTOP]: `min-width: ${WIDTH.DESKTOP_MIN}px`,
  [QueryKeys.DESKTOP_XL]: `min-width: ${WIDTH.DESKTOP_XL_MIN}px`,
  [QueryKeys.MOBILE]: `max-width: ${WIDTH.MOBILE_MAX}px`,
  [QueryKeys.MOBILE_DOWN]: `max-width: ${WIDTH.MOBILE_MAX}px`,
  [QueryKeys.MOBILE_UP]: `min-width: ${WIDTH.MOBILE}px`,
  [QueryKeys.TABLET]: `min-width: ${WIDTH.TABLET_MIN}px) and (max-width: ${WIDTH.TABLET_MAX}px`,
  [QueryKeys.TABLET_DOWN]: `max-width: ${WIDTH.TABLET_MAX}px`,
  [QueryKeys.TABLET_SM_DOWN]: `max-width: ${WIDTH.TABLET_SM_MAX}px`,
  [QueryKeys.TABLET_UP]: `min-width: ${WIDTH.TABLET_MIN}px`,
};

export const media = Object.entries(QUERY).reduce<QueryMap>((accumulator, [key, value]) => {
  return {...accumulator, [key]: `@media (${value})`};
}, {} as QueryMap);
