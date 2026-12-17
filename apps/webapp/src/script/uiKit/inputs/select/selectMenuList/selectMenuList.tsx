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

import type {JSX} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {components, GroupBase, MenuListProps} from 'react-select';

import {closeButtonStyles, headingContainerStyles} from './selectMenuList.styles';

import {CloseIcon} from '../../../dataDisplay/icon/closeIcon';
import type {Theme} from '../../../identity/theme/theme';
import {Option} from '../select';

type SelectMenuListComponentType<IsMulti extends boolean, Group extends GroupBase<Option>> = ((
  props: MenuListProps<Option, IsMulti, Group>,
) => JSX.Element) & {displayName: string};

export const SelectMenuList = <IsMulti extends boolean = false, Group extends GroupBase<Option> = GroupBase<Option>>(
  menuListHeading: string,
  dataUieName: string,
): SelectMenuListComponentType<IsMulti, Group> => {
  function SelectMenuListComponent(props: MenuListProps<Option, IsMulti, Group>): JSX.Element {
    const {selectProps, children} = props;

    const handleClose = (): void => {
      if (!isNullOrUndefined(selectProps.onMenuClose)) {
        selectProps.onMenuClose();
      }
    };

    return (
      <components.MenuList {...props}>
        <div
          {...(isNonEmptyString(dataUieName) && {
            'data-uie-name': `menu-list-${dataUieName}`,
          })}
        >
          <div
            css={(theme: Theme) => {
              return headingContainerStyles(theme);
            }}
          >
            {menuListHeading}
            <button onClick={handleClose} css={closeButtonStyles} aria-label={`Close: ${menuListHeading}`}>
              <CloseIcon width={16} height={16} />
            </button>
          </div>
          {children}
        </div>
      </components.MenuList>
    );
  }
  SelectMenuListComponent.displayName = 'SelectMenuList';
  return SelectMenuListComponent;
};
