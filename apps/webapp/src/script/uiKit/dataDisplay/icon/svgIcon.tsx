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
import {isUndefined} from '@sindresorhus/is';

import type {Theme} from '../../identity/theme/theme';

export interface InternalSVGIconProps<T = SVGSVGElement> extends SVGIconProps<T> {
  realHeight: number;
  realWidth: number;
}

export interface SVGIconProps<T = SVGSVGElement> extends React.SVGProps<T> {
  color?: string;
  height?: number;
  scale?: number;
  shadow?: boolean;
  width?: number;
}

const svgIconStyle: <T>(theme: Theme, props: SVGIconProps<T>) => CSSObject = (theme, {color = theme.general.color}) => {
  return {
    fill: color,
    overflow: 'visible',
  };
};

export const SVGIcon: FunctionComponent<InternalSVGIconProps> = ({
  realWidth,
  realHeight,
  scale = 1,
  width,
  height,
  shadow,
  children,
  fill,
  ...props
}) => {
  let newScale = scale;
  if (!isUndefined(width) || !isUndefined(height)) {
    const widthScale = !isUndefined(width) ? width / realWidth : Infinity;
    const heightScale = !isUndefined(height) ? height / realHeight : Infinity;
    newScale = Math.min(widthScale, heightScale);
  }
  const newWidth = Math.ceil(realWidth * newScale);
  const newHeight = Math.ceil(realHeight * newScale);
  const shadowId = shadow === true ? Math.random().toString() : undefined;
  return (
    <svg
      css={(theme: Theme) => {
        return svgIconStyle(theme, fill === 'none' ? {color: 'transparent'} : props);
      }}
      viewBox={`0 0 ${realWidth} ${realHeight}`}
      width={newWidth}
      height={newHeight}
      {...props}
    >
      {!isUndefined(shadowId) && (
        <defs>
          <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
            <feOffset result="offOut" in="SourceAlpha" dx="0" dy="0" />
            <feGaussianBlur result="blurOut" in="offOut" stdDeviation="2.5" />
            <feBlend in="SourceGraphic" in2="blurOut" mode="normal" />
          </filter>
        </defs>
      )}
      <g filter={!isUndefined(shadowId) ? `url(#${shadowId})` : undefined}>{children}</g>
    </svg>
  );
};
