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

/** @vitest-environment jsdom */

import '../../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {toHaveAttribute} from '@testing-library/jest-dom/matchers';
import type {ReactNode} from 'react';

import {render, screen} from '@testing-library/react';

import {StyledApp} from '../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';

import {CellsSearch} from './cellsSeach';
import type {JSX} from '@emotion/react/jsx-runtime';

const translate: Translate = translationKey => {
  if (translationKey === 'cells.search.allFilesPlaceholder') {
    return 'Search files';
  }

  return translationKey;
};

const rootProviderWrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate}));

const wrapper = ({children}: {children: ReactNode}): JSX.Element => {
  return <StyledApp themeId={THEME_ID.DEFAULT}>{rootProviderWrapper({children})}</StyledApp>;
};

expect.extend({toHaveAttribute} as unknown as Parameters<typeof expect.extend>[0]);

describe('CellsSearch', () => {
  it('displays the files-only search placeholder in the all-files Drive view', () => {
    render(<CellsSearch searchValue="" onSearch={vi.fn()} onClearSearch={vi.fn()} />, {wrapper});

    expect(screen.getByRole('textbox', {name: 'Search files'})).toHaveAttribute('placeholder', 'Search files');
  });
});
