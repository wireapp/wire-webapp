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

import '../../../../../../../test/vitest/intersectionObserverTestSetup';

import '../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../test/vitest/reactTestSetup';
import '@testing-library/jest-dom/vitest';

import {render, type RenderResult} from '@testing-library/react';
import {Maybe} from 'true-myth';

import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';

import {CELLS_SELF_USER_DRIVE_ROLE} from '../../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../page/testSupport/rootContextTestSupport';
import {CellFile, CellNodeType} from '../../../../../types/cellNode';
import {translateForTest} from '../../../../../util/test/translateForTest';

import {CellsTableNameColumn} from './cellsTableNameColumn';

import {FilePreviewProvider} from '../../common/cellsFilePreviewModalContext/cellsFilePreviewModalContext';
import {afterEach, describe, expect, it} from 'vitest';

const file: CellFile = {
  id: 'file-id',
  type: CellNodeType.FILE,
  url: 'https://example.com/file.pdf',
  path: '/file.pdf',
  mimeType: 'application/pdf',
  name: 'file.pdf',
  extension: 'pdf',
  sizeMb: '1 MB',
  sizeBytes: Maybe.nothing(),
  uploadedAtTimestamp: 1700000000000,
  owner: 'John Doe',
  conversationName: 'Marketing Team',
  publicLink: {
    alreadyShared: false,
  },
  tags: [],
  presignedUrlExpiresAt: null,
  user: null,
  selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
};

const renderNameColumn = ({
  selfUserDriveRole = CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
}: {
  selfUserDriveRole?: CellFile['selfUserDriveRole'];
} = {}): RenderResult => {
  const portalRoot = document.createElement('div');
  portalRoot.id = 'wire-app';
  document.body.append(portalRoot);

  const wrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateForTest,
    }),
  );

  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      <FilePreviewProvider>
        <CellsTableNameColumn node={{...file, selfUserDriveRole}} />
      </FilePreviewProvider>
    </StyledApp>,
    {wrapper},
  );
};

describe('CellsTableNameColumn', () => {
  afterEach(() => {
    document.getElementById('wire-app')?.remove();
  });

  it('shows the viewer access icon for viewer-only files', () => {
    const {container} = renderNameColumn();

    expect(container.querySelector('[data-uie-name="cells-table-viewer-access-icon"]')).toBeInTheDocument();
  });

  it('does not show the viewer access icon for editor files', () => {
    const {container} = renderNameColumn({selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR});

    expect(container.querySelector('[data-uie-name="cells-table-viewer-access-icon"]')).not.toBeInTheDocument();
  });
});
