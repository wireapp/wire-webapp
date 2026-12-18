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
import '../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../../test/vitest/reactActTestSetup';

import {describe, expect, it, type Mock, vi} from 'vitest';
import {createRef} from 'react';

import userEvent from '@testing-library/user-event';
import {act, render, screen} from '@testing-library/react';

import {createDeterministicClock, type DeterministicClock} from '@enormora/clock/deterministic-clock';

import {User} from '../../../../../repositories/entity/user/user';
import {ThemeProvider} from '../../../../../uiKit/identity/theme/theme';

import {translateForTest} from '../../../../../util/test/translateForTest';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../testSupport/rootContextTestSupport';

import {ConversationHeaderComponent} from './conversationHeader';

import {SidebarTabs} from '../useSidebarStore';

describe('ConversationHeader', () => {
  type RenderHeaderResult = {
    onSearchTab: Mock;
    onSearchEnterClick: Mock;
    onSearchChange: Mock;
    clock: DeterministicClock;
  };
  const renderHeader = ({
    onSearchTab = vi.fn(),
    onSearchEnterClick = vi.fn(),
    onSearchChange = vi.fn(),
    hasSearchTabResult = vi.fn(() => {
      return true;
    }),
    searchValue = 'search',
    clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
  } = {}): RenderHeaderResult => {
    const wrapper = createRootProviderWrapperForTest(
      createRootContextValueForTest({translate: translateForTest, clock}),
    );
    render(
      <ThemeProvider>
        {wrapper({
          children: (
            <ConversationHeaderComponent
              currentTab={SidebarTabs.RECENT}
              selfUser={new User('', '', translateForTest)}
              showSearchInput
              searchValue={searchValue}
              onSearchChange={onSearchChange}
              searchInputPlaceholder="Search conversations"
              currentFolder={undefined}
              onSearchEnterClick={onSearchEnterClick}
              onSearchTab={onSearchTab}
              hasSearchTabResult={hasSearchTabResult}
              onBeforeSearchTab={vi.fn()}
              jumpToRecentSearch={vi.fn()}
              searchInputRef={createRef()}
            />
          ),
        })}
      </ThemeProvider>,
    );

    return {onSearchTab, onSearchEnterClick, onSearchChange, clock};
  };

  it('updates the search input without committing the query until the debounce expires', async () => {
    const {clock, onSearchChange} = renderHeader();
    const user = userEvent.setup();
    const input = screen.getByRole('textbox');

    await user.type(input, 'a');
    expect(input).toHaveValue('searcha');
    expect(onSearchChange).not.toHaveBeenCalled();

    act(() => {
      return clock.advanceByMilliseconds(200);
    });
    expect(onSearchChange).toHaveBeenCalledWith('searcha');
  });

  it('delegates forward Tab from search to the first-result focus handler', async () => {
    const {onSearchTab} = renderHeader();
    const user = userEvent.setup();
    const input = screen.getByRole('textbox');

    input.focus();
    await user.tab();

    expect(onSearchTab).toHaveBeenCalledTimes(1);
  });

  it('does not intercept Shift+Tab from search', async () => {
    const {onSearchTab} = renderHeader();
    const user = userEvent.setup();
    const input = screen.getByRole('textbox');

    input.focus();
    await user.tab({shift: true});

    expect(onSearchTab).not.toHaveBeenCalled();
  });

  it('keeps Enter delegated to search activation', async () => {
    const {onSearchEnterClick} = renderHeader();
    const user = userEvent.setup();
    const input = screen.getByRole('textbox');

    input.focus();
    await user.keyboard('{Enter}');

    expect(onSearchEnterClick).toHaveBeenCalledTimes(1);
  });
});
