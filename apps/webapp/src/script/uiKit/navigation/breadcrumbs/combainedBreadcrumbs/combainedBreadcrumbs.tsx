/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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

import {ReactNode, type FunctionComponent} from 'react';

import {buttonStyles, itemStyles} from './combainedBreadcrumbs.styles';

import {DropdownMenu} from '../../../surface/dropdownMenu/dropdownMenu';

interface CombainedBreadcrumbsProps {
  items: {name: string; icon?: ReactNode}[];
  onItemClick: (item: {name: string}) => void;
}

export const CombainedBreadcrumbs: FunctionComponent<CombainedBreadcrumbsProps> = ({items, onItemClick}) => {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger asChild>
        <li>
          <button type="button" css={buttonStyles}>
            ...
          </button>
        </li>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        {items.map(crumb => {
          return (
            <DropdownMenu.Item
              key={crumb.name}
              onClick={() => {
                return onItemClick(crumb);
              }}
            >
              <div css={itemStyles}>
                {crumb.icon}
                {crumb.name}
              </div>
            </DropdownMenu.Item>
          );
        })}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
