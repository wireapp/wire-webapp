/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {CSSObject} from '@emotion/react';

import {SVGIconProps} from '../../dataDisplay/icon/svgIcon';
import {COLOR} from '../../identity/colors/colors';
import type {Theme} from '../../identity/theme/theme';
import {childrenWithDefaultProps} from '../../utils/childrenWithDefaultProps';
import {type ButtonProps, filterButtonProps} from '../button/button';
import {buttonStyle} from '../button/button.styles';

export interface RoundIconButtonProps<T = HTMLButtonElement> extends ButtonProps<T> {}

export const roundIconButtonStyle: <T>(theme: Theme, props: RoundIconButtonProps<T>) => CSSObject = (theme, props) => {
  return {
    ...buttonStyle(theme, props),
    alignItems: 'center',
    borderRadius: '50%',
    display: 'flex',
    height: `${props.size}px`,
    justifyContent: 'center',
    lineHeight: 'initial',
    margin: '0 auto',
    minWidth: `${props.size}px`,
    padding: 0,
    width: `${props.size}px`,
  };
};

export function RoundIconButton({
  children,
  backgroundColor = COLOR.BLUE,
  size = 32,
  ...props
}: RoundIconButtonProps): React.ReactElement {
  const buttonProps = {...props, backgroundColor, size};

  return (
    <button
      css={(theme: Theme) => {
        return roundIconButtonStyle(theme, buttonProps);
      }}
      {...filterButtonProps(buttonProps)}
    >
      {childrenWithDefaultProps<SVGSVGElement, SVGIconProps>({children, defaultProps: {color: COLOR.WHITE}})}
    </button>
  );
}
