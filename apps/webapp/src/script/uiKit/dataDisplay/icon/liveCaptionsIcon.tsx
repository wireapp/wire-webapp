/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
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

import {SVGIcon, SVGIconProps} from './svgIcon';

export const LiveCaptionsIcon: FunctionComponent<SVGIconProps> = props => {
  return (
    <SVGIcon realWidth={16} realHeight={16} {...props}>
      <path
        fillRule="evenodd"
        d="M1 2h14c.6 0 1 .4 1 1v10c0 .6-.4 1-1 1H1a1 1 0 0 1-1-1V3c0-.6.4-1 1-1zm1.5 5v1.5h5V7h-5zM9 7v1.5h4.5V7H9zm-6.5 3v1.5h3V10h-3zM7 10v1.5h6.5V10H7z"
      />
    </SVGIcon>
  );
};
