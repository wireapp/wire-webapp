/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */
import '@testing-library/jest-dom/vitest';
import '../../../../../../../../../util/test/mock/wireEnvMock';

import 'core-js/full/reflect';

import '../../../../../../../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../../../../../../../test/vitest/reactActTestSetup';

import {render, screen, type RenderResult} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {container} from 'tsyringe';

import {
  CELLS_SELF_USER_DRIVE_ROLE,
  CellsSelfUserDriveRoleProvider,
} from '../../../../../../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {CellsRepository} from '../../../../../../../../../repositories/cells/cellsRepository';
import {ThemeProvider} from '../../../../../../../../../uiKit/identity/theme/theme';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../../../page/testSupport/rootContextTestSupport';

import {FilePreviewModal} from './filePreviewModal';

const defaultProps = {
  id: 'file-id',
  fileUrl: 'https://example.com/file.txt',
  fileName: 'file',
  fileExtension: 'txt',
  senderName: 'Sender',
  timestamp: 1700000000000,
  isOpen: true,
  onClose: vi.fn(),
  isLoading: false,
  isError: false,
};

const renderFilePreviewModal = (): RenderResult => {
  const rootProviderWrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: key => {
        return key;
      },
    }),
  );

  return render(
    <ThemeProvider>
      {rootProviderWrapper({
        children: (
          <CellsSelfUserDriveRoleProvider selfUserDriveRole={CELLS_SELF_USER_DRIVE_ROLE.VIEWER}>
            <FilePreviewModal {...defaultProps} />
          </CellsSelfUserDriveRoleProvider>
        ),
      })}
    </ThemeProvider>,
  );
};

describe('FilePreviewModal', () => {
  beforeEach(() => {
    container.registerInstance(CellsRepository, {} as CellsRepository);
  });

  afterEach(() => {
    container.reset();
  });

  it('hides download for a conversation viewer', async () => {
    renderFilePreviewModal();

    await screen.findByRole('dialog');

    expect(screen.queryByRole('button', {name: 'cells.imageFullScreenModal.downloadButton'})).not.toBeInTheDocument();
  });
});
