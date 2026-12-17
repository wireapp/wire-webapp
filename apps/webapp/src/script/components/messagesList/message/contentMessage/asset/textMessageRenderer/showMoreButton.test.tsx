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

import '../../../../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {fireEvent, render} from '@testing-library/react';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../page/testSupport/rootContextTestSupport';

import {ShowMoreButton} from './showMoreButton';
import {translateForTest} from '../../../../../../util/test/translateForTest';

describe('ShowMoreButton', () => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({translate: translateForTest}),
  );

  it('toggles button show more/show less for a quoted message', () => {
    let show = true;
    const setShowFullText = vi.fn(show => {
      return !show;
    });
    const {getByRole, getByText, rerender} = render(
      <ShowMoreButton active={show} onClick={setShowFullText} isFocusable />,
      {wrapper: rootProviderWrapper},
    );

    expect(getByText('replyQuoteShowLess')).not.toBeNull();

    const toggleShowBtn = getByRole('button', {name: 'replyQuoteShowLess'});
    fireEvent.click(toggleShowBtn);
    expect(setShowFullText).toHaveBeenCalled();

    show = false;

    // re-render the same component with different props
    rerender(<ShowMoreButton active={show} onClick={setShowFullText} isFocusable />);
    fireEvent.click(toggleShowBtn);

    expect(setShowFullText).toHaveBeenCalled();
    expect(getByText('replyQuoteShowMore')).not.toBeNull();
  });
});
