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
import '../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ReactNode, type FunctionComponent} from 'react';

import {act, render, screen} from '@testing-library/react';
import {container} from 'tsyringe';
import {Maybe} from 'true-myth';

import {CELLS_SELF_USER_DRIVE_ROLE} from '../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {ThemeProvider} from '../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {CellFile, CellNodeType} from '../../../../types/cellNode';

import {CellsFilePreviewModal} from './cellsFilePreviewModal';
import {
  CellsFilePreviewModalContext,
  CellsFilePreviewModalContextValue,
} from '../common/cellsFilePreviewModalContext/cellsFilePreviewModalContext';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

const translate = (key: string): string => {
  return (
    {
      'cells.imageFullScreenModal.closeButton': 'Close',
      'cells.imageFullScreenModal.downloadButton': 'Download',
      'cells.options.label': 'More options',
      'cells.options.versionHistory': 'Version History',
      'fileFullscreenModal.editor.iframeTitle': 'Collabora editor',
    }[key] ?? key
  );
};

type CreateRootProviderWrapperResult = (properties: {readonly children: ReactNode}) => ReactNode;
const createRootProviderWrapper = ({
  fireAndForgetInvoker,
}: {
  fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
}): CreateRootProviderWrapperResult => {
  return createRootProviderWrapperForTest(
    createRootContextValueForTest({
      fireAndForgetInvoker,
      translate,
    }),
  );
};

const file: CellFile = {
  id: 'file-id',
  type: CellNodeType.FILE,
  url: 'https://example.com/document.docx',
  path: '/document.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  name: 'document',
  extension: 'docx',
  sizeMb: '1 MB',
  sizeBytes: Maybe.nothing(),
  previewImageUrl: 'https://example.com/document-preview.jpg',
  uploadedAtTimestamp: 1700000000000,
  owner: 'John Doe',
  conversationName: 'Team',
  tags: [],
  presignedUrlExpiresAt: null,
  user: null,
  selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
};

const FakeFilePreviewProvider: FunctionComponent<{
  children: ReactNode;
  selfUserDriveRole: CellFile['selfUserDriveRole'];
  selectedFile?: CellFile;
}> = ({
  children,
  selfUserDriveRole,
  selectedFile = file,
}: {
  children: ReactNode;
  selfUserDriveRole: CellFile['selfUserDriveRole'];
  selectedFile?: CellFile;
}) => {
  const value: CellsFilePreviewModalContextValue = {
    id: 'preview-context-id',
    selectedFile: {...selectedFile, selfUserDriveRole},
    isEditMode: true,
    handleOpenFile: vi.fn(),
    handleCloseFile: vi.fn(),
  };

  return <CellsFilePreviewModalContext.Provider value={value}>{children}</CellsFilePreviewModalContext.Provider>;
};

describe('CellsFilePreviewModal', () => {
  beforeEach(() => {
    container.registerInstance(CellsRepository, {
      getNode: vi.fn().mockResolvedValue({
        EditorURLs: {
          collabora: {
            ExpiresAt: '1000',
            Url: 'https://cells.example.com/editor?token=abc',
          },
        },
        IsRecycled: false,
      }),
    } as unknown as CellsRepository);
  });

  afterEach(() => {
    container.reset();
  });

  type RenderModalResult = {fireAndForgetInvoker: FireAndForgetInvoker};
  const renderModal = ({
    selfUserDriveRole,
    selectedFile,
  }: {
    selfUserDriveRole: CellFile['selfUserDriveRole'];
    selectedFile?: CellFile;
  }): RenderModalResult => {
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    render(
      <ThemeProvider>
        {createRootProviderWrapper({fireAndForgetInvoker})({
          children: (
            <FakeFilePreviewProvider selfUserDriveRole={selfUserDriveRole} selectedFile={selectedFile}>
              <CellsFilePreviewModal />
            </FakeFilePreviewProvider>
          ),
        })}
      </ThemeProvider>,
    );

    return {fireAndForgetInvoker};
  };

  it('uses the global drive file role when rendering fullscreen actions', async () => {
    renderModal({selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER});

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Editing'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'More options'})).not.toBeInTheDocument();
    expect(screen.queryByTitle('Collabora editor')).not.toBeInTheDocument();
  });

  it('keeps fullscreen modification actions available for editors', async () => {
    const {fireAndForgetInvoker} = renderModal({selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR});

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Download'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Editing'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'More options'})).toBeInTheDocument();
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });
    expect(await screen.findByTitle('Collabora editor')).toBeInTheDocument();
  });
});
