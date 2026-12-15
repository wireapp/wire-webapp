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

import {SVGIcon, type SVGIconProps} from './svgIcon';

export const SIGNAL_STRENGTH_LEVELS = {none: 0, low: 1, medium: 2, high: 3} as const;
export type SignalStrengthLevel = (typeof SIGNAL_STRENGTH_LEVELS)[keyof typeof SIGNAL_STRENGTH_LEVELS];
const inactiveOpacity = 0.22;

export const SignalStrengthIcon: FunctionComponent<SVGIconProps & {level: SignalStrengthLevel}> = ({
  level,
  ...props
}) => {
  return (
    <SVGIcon realWidth={18} realHeight={16} fill="none" aria-hidden="true" focusable="false" {...props}>
      <rect
        x="2"
        y="10"
        width="3"
        height="4"
        rx="0.6"
        fill="currentColor"
        opacity={level >= SIGNAL_STRENGTH_LEVELS.low ? 1 : inactiveOpacity}
      />
      <rect
        x="7"
        y="6"
        width="3"
        height="8"
        rx="0.6"
        fill="currentColor"
        opacity={level >= SIGNAL_STRENGTH_LEVELS.medium ? 1 : inactiveOpacity}
      />
      <rect
        x="12"
        y="2"
        width="3"
        height="12"
        rx="0.6"
        fill="currentColor"
        opacity={level >= SIGNAL_STRENGTH_LEVELS.high ? 1 : inactiveOpacity}
      />
    </SVGIcon>
  );
};
