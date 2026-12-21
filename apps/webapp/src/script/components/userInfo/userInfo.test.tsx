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

import '@testing-library/jest-dom/vitest';
import '../../../../test/vitest/reactTestSetup';

import type {ReactElement} from 'react';

import {fireEvent, render, screen, waitFor, type RenderResult} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {User} from '../../repositories/entity/user/user';
import {ThemeProvider} from '../../uiKit/identity/theme/theme';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../util/test/translateForTest';

import {UserInfo} from './userInfo';

type UserInfoTestOptions = {
  readonly user: User;
  readonly title?: string;
  readonly showTruncatedNameTooltip?: boolean;
  readonly isNameFocusVisible?: boolean;
};

function createUserInfoElement(options: UserInfoTestOptions): ReactElement {
  return (
    <ThemeProvider>
      <UserInfo {...options} />
    </ThemeProvider>
  );
}

function renderUserInfo(options: UserInfoTestOptions): RenderResult {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );

  const result = render(createUserInfoElement(options), {wrapper: rootProviderWrapper});

  result.container.id = 'wire-app';

  return result;
}

function setNameWidthForTruncationTest(nameLabel: HTMLElement): void {
  Object.defineProperties(nameLabel, {
    scrollWidth: {configurable: true, value: 120},
    clientWidth: {configurable: true, value: 48},
  });
}

describe('UserInfo', () => {
  it('shows the localized unavailable label in the tooltip and reopens after keyboard refocus', async () => {
    const unavailableUser = new User('', 'example.com', translateForTest);
    unavailableUser.name('Sensitive raw name');

    const result = renderUserInfo({
      user: unavailableUser,
      showTruncatedNameTooltip: true,
    });
    const nameLabel = screen.getByText('unavailableUser');
    setNameWidthForTruncationTest(nameLabel);

    const userInfoWithKeyboardFocus = createUserInfoElement({
      user: unavailableUser,
      showTruncatedNameTooltip: true,
      isNameFocusVisible: true,
    });
    result.rerender(userInfoWithKeyboardFocus);
    fireEvent.scroll(window);

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('unavailableUser');
    });

    expect(screen.getByRole('tooltip')).not.toHaveTextContent('Sensitive raw name');
    expect(screen.queryByText('Sensitive raw name')).not.toBeInTheDocument();
    expect(nameLabel).not.toHaveAttribute('title');

    fireEvent.keyDown(document, {key: 'Escape'});
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    result.rerender(
      createUserInfoElement({
        user: unavailableUser,
        showTruncatedNameTooltip: true,
      }),
    );
    result.rerender(userInfoWithKeyboardFocus);

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('unavailableUser');
    });
  });

  it('preserves an explicit native title for legacy consumers', () => {
    const availableUser = new User('user-id', 'example.com', translateForTest);
    availableUser.name('Displayed name');

    renderUserInfo({
      user: availableUser,
      title: 'Explicit title',
    });

    expect(screen.getByText('Displayed name')).toHaveAttribute('title', 'Explicit title');
  });

  it('uses the localized unavailable label for the default native title', () => {
    const unavailableUser = new User('', 'example.com', translateForTest);
    unavailableUser.name('Sensitive raw name');

    renderUserInfo({
      user: unavailableUser,
    });

    expect(screen.getByText('unavailableUser')).toHaveAttribute('title', 'unavailableUser');
    expect(screen.queryByTitle('Sensitive raw name')).not.toBeInTheDocument();
  });

  it('keeps a hovered name tooltip open while the pointer moves onto its portal content', async () => {
    const availableUser = new User('user-id', 'example.com', translateForTest);
    availableUser.name('Long displayed name');
    let rowActionCount = 0;
    let contextMenuActionCount = 0;
    const rootProviderWrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest}),
    );

    const result = render(
      <ThemeProvider>
        <div
          role="button"
          aria-label="Contact row"
          onClick={() => {
            rowActionCount += 1;
          }}
          onContextMenu={() => {
            contextMenuActionCount += 1;
          }}
        >
          <UserInfo user={availableUser} title="" showTruncatedNameTooltip />
        </div>
      </ThemeProvider>,
      {wrapper: rootProviderWrapper},
    );
    result.container.id = 'wire-app';

    setNameWidthForTruncationTest(screen.getByText('Long displayed name'));

    fireEvent.mouseEnter(screen.getByRole('presentation'), {clientX: 24, clientY: 36});

    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent('Long displayed name');
    });

    const tooltip = screen.getByRole('tooltip');
    fireEvent.mouseLeave(screen.getByRole('presentation'), {relatedTarget: tooltip});
    fireEvent.click(tooltip);
    fireEvent.contextMenu(tooltip);

    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    expect(rowActionCount).toBe(0);
    expect(contextMenuActionCount).toBe(0);
  });
});
