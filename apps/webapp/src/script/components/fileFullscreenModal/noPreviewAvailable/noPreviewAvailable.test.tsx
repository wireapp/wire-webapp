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

import '../../../../../test/vitest/reactTestSetup';

import {render, screen, type RenderResult} from '@testing-library/react';
import type {ReactNode} from 'react';

import {
  CELLS_SELF_USER_DRIVE_ROLE,
  CellsSelfUserDriveRoleProvider,
  type CellsSelfUserDriveRole,
} from '../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import {NoPreviewAvailable} from './noPreviewAvailable';
import {describe, expect, it} from 'vitest';

const translate = (key: string): string => {
  return (
    {
      'fileFullscreenModal.noPreviewAvailable.title': 'No preview available',
      'fileFullscreenModal.noPreviewAvailable.description': 'Download this file to view it.',
      'fileFullscreenModal.noPreviewAvailable.viewerDescription':
        "Previews aren't available for this file type, and viewers can't download files.",
      'fileFullscreenModal.noPreviewAvailable.callToAction': 'Download',
    }[key] ?? key
  );
};

const defaultProps = {
  fileExtension: 'zip',
  fileName: 'archive',
  fileUrl: 'https://example.com/archive.zip',
};

type CreateWrapperResult = (properties: {readonly children: ReactNode}) => ReactNode;
const createWrapper = (): CreateWrapperResult => {
  return createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate,
    }),
  );
};

describe('NoPreviewAvailable', () => {
  const renderPlaceholder = (selfUserDriveRole: CellsSelfUserDriveRole): RenderResult => {
    return render(
      <StyledApp themeId={THEME_ID.DEFAULT}>
        {createWrapper()({
          children: (
            <CellsSelfUserDriveRoleProvider selfUserDriveRole={selfUserDriveRole}>
              <NoPreviewAvailable {...defaultProps} />
            </CellsSelfUserDriveRoleProvider>
          ),
        })}
      </StyledApp>,
    );
  };

  it('hides download action when download is restricted', () => {
    renderPlaceholder(CELLS_SELF_USER_DRIVE_ROLE.VIEWER);

    expect(screen.queryByRole('button', {name: 'Download'})).toBeNull();
  });

  it('shows viewer-specific message when download is restricted', () => {
    renderPlaceholder(CELLS_SELF_USER_DRIVE_ROLE.VIEWER);

    expect(
      screen.getByText("Previews aren't available for this file type, and viewers can't download files."),
    ).toBeDefined();
  });

  it('shows download action when download is allowed', () => {
    renderPlaceholder(CELLS_SELF_USER_DRIVE_ROLE.EDITOR);

    expect(screen.getByRole('button', {name: 'Download'})).toBeDefined();
    expect(screen.getByText('Download this file to view it.')).toBeDefined();
  });
});
