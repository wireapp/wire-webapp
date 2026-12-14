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

import {keyframes} from '@emotion/react';
import {isUndefined} from '@sindresorhus/is';

import {COLOR} from '../../identity/colors/colors';
import {ANIMATION, DURATION} from '../../identity/motions/motions';

const loadingTrackOpacity = 0.08;

export interface LoadingProps<T = SVGSVGElement> extends React.SVGProps<T> {
  color?: string;
  progress?: number;
  size?: number;
}

export const Loading: FunctionComponent<LoadingProps> = ({
  progress = undefined,
  size = 43,
  color = '#218fd1',
  ...props
}) => {
  const pathLength = 125.68;
  const rotationOffset = -0.75;
  const rotationDelay = DURATION.EXTRA_LONG * rotationOffset;
  const fillAnimation = keyframes`
    0% {
      stroke-dashoffset: ${pathLength + pathLength};
    }
    100% {
      stroke-dashoffset: 0;
    }
  `;

  return (
    <svg width={size} height={size} viewBox="0 0 43 43" strokeWidth="3" fill="none" {...props}>
      <circle cx="21.5" cy="21.5" r="20" stroke={COLOR.opaque(color, loadingTrackOpacity)} />
      <circle
        css={
          isUndefined(progress)
            ? {
                animation: `${fillAnimation} ${DURATION.EXTRA_LONG}ms ease-in-out infinite,
              ${ANIMATION.rotate} ${DURATION.EXTRA_LONG}ms linear ${rotationDelay}ms infinite`,
                strokeDasharray: pathLength,
                transformOrigin: '50% 50%',
              }
            : undefined
        }
        cx="21.5"
        cy="21.5"
        r="20"
        stroke={color}
        strokeLinecap="round"
        strokeDasharray={pathLength}
        strokeDashoffset={!isUndefined(progress) ? `${pathLength - pathLength * progress}` : undefined}
      />
    </svg>
  );
};
