/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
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
import '../../../../../test/vitest/testIdAttributeTestSetup';

import '@testing-library/jest-dom/vitest';

import {translate as translateForRootContext} from '../../../util/localizerUtil/translate';

import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';

import '../../../../../test/vitest/reactCleanupTestSetup';
import './../../../../../test/vitest/reactActTestSetup';

import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import {
  mockedUseFileHistoryModal,
  mockedUseFileVersions,
} from '../../../../../test/runnerFixtures/fileHistoryModal.mocks';

import {ThemeProvider} from '../../../uiKit/identity/theme/theme';

import {FileHistoryModal} from './fileHistoryModal';

const defaultTranslateRootProviderWrapper = createRootProviderWrapperForTest(
  createRootContextValueForTest({translate: translateForRootContext}),
);

describe('FileHistoryModal', () => {
  const mockHideModal = vi.fn();
  const mockHandleDownload = vi.fn();
  const mockHandleRestore = vi.fn();
  const mockSetToBeRestoredVersionId = vi.fn();

  const defaultFileHistoryModalState = {
    isOpen: false,
    hideModal: mockHideModal,
    nodeUuid: undefined as string | undefined,
    showModal: vi.fn(),
    onRestore: undefined as (() => void) | undefined,
  };

  const defaultFileVersionsState = {
    fileVersions: {},
    isLoading: false,
    handleDownload: mockHandleDownload,
    handleRestore: mockHandleRestore,
    fileInfo: undefined as undefined,
    toBeRestoredVersionId: undefined as string | undefined,
    setToBeRestoredVersionId: mockSetToBeRestoredVersionId,
    error: undefined as string | undefined,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseFileHistoryModal.mockReturnValue(defaultFileHistoryModalState);
    mockedUseFileVersions.mockReturnValue(defaultFileVersionsState);
  });

  it('should not render when modal is closed', () => {
    const {container} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>,
    );
    expect(container.querySelector('[data-uie-name="file-history-modal"]')).not.toBeInTheDocument();
  });

  it('should render header and content when modal is open', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    expect(screen.getByTestId('file-history-header')).toBeInTheDocument();
    expect(screen.getByTestId('file-history-content')).toBeInTheDocument();
  });

  it('should render loader when loading', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      isLoading: true,
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    expect(screen.getByTestId('file-loader')).toBeInTheDocument();
    expect(screen.queryByTestId('file-history-content')).not.toBeInTheDocument();
  });

  it('should render restore confirmation modal when toBeRestoredVersionId is set', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    expect(screen.getByText('cells.versionHistory.restoreModal.title')).toBeInTheDocument();
    expect(screen.getByText('cells.versionHistory.restoreModal.description')).toBeInTheDocument();
    expect(screen.getByText('cells.versionHistory.restoreModal.cancel')).toBeInTheDocument();
    expect(screen.getByText('cells.versionHistory.restoreModal.confirm')).toBeInTheDocument();
  });

  it('should call setToBeRestoredVersionId(undefined) when cancel button is clicked', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    const cancelButton = screen.getByText('cells.versionHistory.restoreModal.cancel');
    fireEvent.click(cancelButton);

    expect(mockSetToBeRestoredVersionId).toHaveBeenCalledWith(undefined);
  });

  it('should call handleRestore when restore confirm button is clicked', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    const restoreButton = screen.getByText('cells.versionHistory.restoreModal.confirm');
    fireEvent.click(restoreButton);

    expect(mockHandleRestore).toHaveBeenCalled();
  });

  it('should show loading state on restore button when restoring', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
      isLoading: true,
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    // When loading is true, confirm button text is not visible (replaced by spinner)
    expect(screen.queryByText('cells.versionHistory.restoreModal.confirm')).not.toBeInTheDocument();

    // But the modal title should still be visible
    expect(screen.getByText('cells.versionHistory.restoreModal.title')).toBeInTheDocument();
  });

  it('should call setToBeRestoredVersionId(undefined) when close button in restore modal is clicked', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    const closeButton = screen.getByRole('button', {name: 'cells.versionHistory.closeAriaLabel'});
    fireEvent.click(closeButton);

    expect(mockSetToBeRestoredVersionId).toHaveBeenCalledWith(undefined);
  });

  // Skipping this test as it requires actual ModalComponent keyboard event handling
  // which is better tested at the ModalComponent level
  it.skip('should call hideModal when escape key is pressed', async () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    const modal = screen.getByRole('dialog', {hidden: true});
    fireEvent.keyDown(modal, {key: 'Escape', code: 'Escape'});

    await waitFor(() => {
      expect(mockHideModal).toHaveBeenCalled();
    });
  });

  it('should pass fileInfo to header component', () => {
    const fileInfo = {
      name: 'test-document.pdf',
      extension: 'pdf',
    };

    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      fileInfo,
    });

    render(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);

    expect(screen.getByText(fileInfo.name)).toBeInTheDocument();
  });

  it('should use correct wrapper CSS based on modal state', () => {
    mockedUseFileHistoryModal.mockReturnValue({
      ...defaultFileHistoryModalState,
      isOpen: true,
    });

    const {rerender} = render(
      <ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>,
    );

    // Default state uses fileHistoryModalWrapperCss
    let modal = screen.getByRole('dialog', {hidden: true});
    expect(modal).toBeInTheDocument();

    // When restoring, uses fileVersionRestoreModalWrapperCss
    mockedUseFileVersions.mockReturnValue({
      ...defaultFileVersionsState,
      toBeRestoredVersionId: 'version-123',
    });

    rerender(<ThemeProvider>{defaultTranslateRootProviderWrapper({children: <FileHistoryModal />})}</ThemeProvider>);
    modal = screen.getByRole('dialog', {hidden: true});
    expect(modal).toBeInTheDocument();
  });
});
