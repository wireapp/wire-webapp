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

import {ReactNode} from 'react';
import '@testing-library/jest-dom/vitest';

import {render, screen} from '@testing-library/react';

import {StyledApp} from '../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../uiKit/identity/theme/theme';

import {CellsStateInfo} from './cellsStateInfo';
import type {JSX} from '@emotion/react/jsx-runtime';
import {describe, expect, it} from 'vitest';

const withTheme = (component: ReactNode): JSX.Element => {
  return <StyledApp themeId={THEME_ID.DEFAULT}>{component}</StyledApp>;
};

describe('CellsStateInfo', () => {
  it('renders description-only default state', () => {
    render(withTheme(<CellsStateInfo description="Deleted files appear here." />));

    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByText('Deleted files appear here.')).toBeInTheDocument();
  });

  it('announces search no-results state with heading and description', () => {
    render(
      withTheme(
        <CellsStateInfo variant="search" heading="No results found" description="Try to adjust your search." />,
      ),
    );

    const status = screen.getByRole('status');

    expect(status).toHaveTextContent('No results found');
    expect(status).toHaveTextContent('Try to adjust your search.');
  });
});
