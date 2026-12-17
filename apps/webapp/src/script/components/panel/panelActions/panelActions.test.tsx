/*
 * Wire
 * Copyright (C) 2021 Wire Swiss GmbH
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

/** @vitest-environment jsdom */

import '../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {render, fireEvent} from '@testing-library/react';
import {noop} from 'noop-esm';

import {CopyIcon, EditIcon, PickupIcon} from '../../icon';

import {PanelActions, MenuItem} from './panelActions';

describe('PanelActions', () => {
  it('displays a single action', () => {
    const onItemClick = vi.fn();
    const items: MenuItem[] = [{click: onItemClick, Icon: EditIcon, identifier: 'testIdentifier', label: 'testLabel'}];

    const {getByRole, queryByText} = render(<PanelActions items={items} />);

    const mainAction = getByRole('button', {name: items[0].label});

    expect(queryByText(items[0].label)).not.toBeNull();
    expect(mainAction).not.toBeNull();

    fireEvent.click(mainAction);
    expect(onItemClick).toHaveBeenCalled();
  });

  it('displays more than one action', () => {
    const items: MenuItem[] = [
      {click: noop, Icon: CopyIcon, identifier: 'mainIdentifier', label: 'mainLabel'},
      {click: noop, Icon: PickupIcon, identifier: 'secondaryIdentifier', label: 'secondaryLabel'},
    ];

    const {queryByText, getByRole} = render(<PanelActions items={items} />);

    expect(queryByText(items[0].label)).not.toBeNull();

    expect(getByRole('button', {name: items[0].label})).not.toBeNull();

    expect(getByRole('button', {name: items[1].label})).not.toBeNull();
  });
});
