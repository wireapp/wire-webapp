/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {useEffect, useState, type FunctionComponent} from 'react';

import {CSSObject} from '@emotion/react';
import {isNonEmptyString} from '@sindresorhus/is';

import {COLOR} from '../../identity/colors/colors';
import {DURATION, EASE} from '../../identity/motions/motions';
import {IsInViewport, type IsInViewportProps} from '../../utils/isInViewport';
import {filterProps} from '../../utils/util';

const largeAvatarBorderWidth = 2;
const avatarFontSizeDivisor = 2.2;
const avatarGridFontWeight = 700;
const avatarFontWeight = 400;
const maximumAvatarInitialsLength = 2;

export const DEFAULT_AVATAR_SIZE = 28;

export interface AvatarProps<T = HTMLDivElement> extends IsInViewportProps<T> {
  backgroundColor?: string;
  borderColor?: string;
  fetchImage?: () => void;
  forceInitials?: boolean;
  isAvatarGridItem?: boolean;
  name?: string;
  size?: number;
  url?: string;
}

const avatarStyle: <T>(props: AvatarProps<T>) => CSSObject = ({
  color = COLOR.WHITE,
  url,
  borderColor,
  backgroundColor = COLOR.GRAY,
  size = DEFAULT_AVATAR_SIZE,
  isAvatarGridItem,
}) => {
  const BORDER_SIZE_LIMIT = 32;
  const borderSize = size > BORDER_SIZE_LIMIT ? largeAvatarBorderWidth : 1;
  const borderWidth = isNonEmptyString(url) ? 0 : borderSize;
  const fontSize = `${Math.ceil(size / avatarFontSizeDivisor)}px`;

  return {
    alignItems: 'center',
    backgroundColor: backgroundColor,
    borderRadius: isAvatarGridItem === true ? '0' : '50%',
    boxShadow: isAvatarGridItem === true ? 'none' : `inset 0 0 0 ${borderWidth}px ${borderColor}`,
    color,
    display: 'flex',
    fontSize,
    fontWeight: isAvatarGridItem === true ? avatarGridFontWeight : avatarFontWeight,
    height: `${size}px`,
    justifyContent: 'center',
    minHeight: `${size}px`,
    minWidth: `${size}px`,
    overflow: 'hidden',
    width: `${size}px`,
  };
};

const filteredAvatarProps = (props: AvatarProps): Object => {
  return filterProps(props, [
    'size',
    'forceInitials',
    'name',
    'url',
    'borderColor',
    'backgroundColor',
    'fetchImage',
    'isAvatarGridItem',
  ]);
};

export const Avatar: FunctionComponent<AvatarProps> = props => {
  const {url, forceInitials, name, fetchImage, isAvatarGridItem} = props;
  const [scale, setScale] = useState(0);
  useEffect(() => {
    if (isNonEmptyString(url)) {
      requestAnimationFrame(() => {
        return setScale(1);
      });
    }
  }, [url]);
  const getInitials = (name: string = ''): string => {
    return name
      .split(' ')
      .filter(Boolean)
      .map(([initial]) => {
        return initial.toUpperCase();
      })
      .join('')
      .substring(0, isAvatarGridItem === true ? 1 : maximumAvatarInitialsLength);
  };

  return (
    <IsInViewport
      checkViewportOnce
      onEnterViewport={fetchImage}
      disabled={isNonEmptyString(url)}
      css={avatarStyle(props)}
      data-uie-name={
        forceInitials !== true && isNonEmptyString(url) ? 'element-avatar-image' : 'element-avatar-initials'
      }
      {...filteredAvatarProps(props)}
    >
      {forceInitials === true || !isNonEmptyString(url) ? (
        getInitials(name)
      ) : (
        <div
          css={{
            backgroundImage: `url(${url})`,
            backgroundPosition: 'center',
            backgroundSize: 'cover',
            borderRadius: isAvatarGridItem === true ? '0' : '50%',
            minHeight: '100%',
            minWidth: '100%',
            opacity: scale,
            transform: `scale(${scale})`,
            transition: `all ${DURATION.DEFAULT}ms ${EASE.QUART}`,
            width: '100%',
          }}
        />
      )}
    </IsInViewport>
  );
};
