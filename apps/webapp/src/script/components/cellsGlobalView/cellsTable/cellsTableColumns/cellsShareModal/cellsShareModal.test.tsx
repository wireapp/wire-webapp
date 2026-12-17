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

import '../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../test/vitest/reactTestSetup';

import type {ReactNode} from 'react';

import {render, screen} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {Maybe} from 'true-myth';

import {StyledApp} from '../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../uiKit/identity/theme/theme';

import {CELLS_SELF_USER_DRIVE_ROLE} from '../../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import type {CellsRepository} from '../../../../../repositories/cells/cellsRepository';
import {createFireAndForgetInvokerForTest} from '../../../../../page/testSupport/rootContextTestSupport';
import {CellNodeType, type CellNode} from '../../../../../types/cellNode';

import {CellsShareModal} from './cellsShareModal';

import {useCellsStore} from '../../../common/useCellsStore/useCellsStore';
import type {JSX} from '@emotion/react/jsx-runtime';

const withTheme = (component: ReactNode): JSX.Element => {
  return <StyledApp themeId={THEME_ID.DEFAULT}>{component}</StyledApp>;
};

describe('CellsShareModal', () => {
  const nodeId = 'node-id';

  const createNode = (): CellNode => {
    return {
      id: nodeId,
      name: 'file.pdf',
      path: '/file.pdf',
      mimeType: 'application/pdf',
      sizeMb: '1',
      sizeBytes: Maybe.nothing(),
      extension: 'pdf',
      uploadedAtTimestamp: 0,
      owner: 'owner',
      conversationName: 'Conversation',
      tags: [],
      presignedUrlExpiresAt: null,
      user: null,
      type: CellNodeType.FILE,
      selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
    };
  };

  const createCellsRepository = (): CellsRepository => {
    return {
      createPublicLink: vi.fn(),
      getPublicLink: vi.fn(),
      deletePublicLink: vi.fn(),
      updatePublicLink: vi.fn(),
    } as unknown as CellsRepository;
  };

  beforeEach(() => {
    useCellsStore.getState().clearAll();
    useCellsStore.getState().setNodes([createNode()]);
  });

  it('renders the global share modal public-link control outside RootProvider', () => {
    render(
      withTheme(
        <CellsShareModal
          type="file"
          uuid={nodeId}
          cellsRepository={createCellsRepository()}
          fireAndForgetInvoker={createFireAndForgetInvokerForTest()}
          modalId="modal-id"
          translate={key => {
            return key;
          }}
        />,
      ),
    );

    expect(screen.getByLabelText('cells.shareModal.enablePublicLink')).toBeTruthy();
  });
});
