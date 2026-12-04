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

import {ReadableStream as NodeReadableStream} from 'node:stream/web';

import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import type {ReactElement} from 'react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import userEvent from '@testing-library/user-event';
import {noop} from 'noop-esm';

import {BackendError} from '../../../../apiClient/http/backendError';
import {StatusCode} from '../../../../apiClient/http';
import {ThemeProvider, themes, THEME_ID} from '../../../../uiKit/identity/theme/theme';
import {PrimaryModalComponent} from '../../../modals/primaryModal/primaryModal';
import {JobsTaskStatus, RestActionStatus} from 'cells-sdk-ts';
import {Maybe} from 'true-myth';
import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import type {Conversation} from '../../../../repositories/entity/conversation';
import * as utilities from '../../../../util/util';

import {
  createExecutingFireAndForgetInvokerForTest,
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {
  driveBulkDownloadFeatureToggleName,
  driveBulkRestoreFeatureToggleName,
  previewDefaultEnabledStartupFeatureToggleNames,
} from '../../../../featureToggles/startupFeatureToggleNames';
import {CellNode, CellNodeType} from '../../../../types/cellNode';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import {translateForTest} from '../../../../util/test/translateForTest';
import {CellsEmptyBinAction} from '../cellsHeader/cellsEmptyBinAction/cellsEmptyBinAction';
import type {SharedDriveUploadController} from '../sharedDriveUploadController';
import {SharedDriveUploadStatusProvider} from '../sharedDriveUploadStatusContext';
import {SharedDriveUploadStatusPopupHost} from '../sharedDriveUploadStatusPopupHost';

import {CellsTable} from './cellsTable';

import {
  CELLS_SELF_USER_DRIVE_ROLE,
  CellsSelfUserDriveRoleProvider,
  CellsSelfUserDriveRole,
} from '../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

const originalReadableStreamDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'ReadableStream');

const createArchiveStream = (): ReadableStream<Uint8Array> => {
  return new NodeReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
      controller.close();
    },
  }) as unknown as ReadableStream<Uint8Array>;
};

const translateSelectionForTest: Translate = (key, substitutions) => {
  if (key === 'cells.selection.selectedCount') {
    return `${substitutions?.count} selected`;
  }
  if (key === 'cells.selection.selectItem') {
    return `Select ${substitutions?.name}`;
  }
  if (key === 'cells.selection.allItemsOnPage') {
    return 'all items on this page';
  }
  if (key === 'cells.selection.clear') {
    return 'Clear selection';
  }
  if (key === 'cells.selection.move') {
    return 'Move';
  }
  if (key === 'cells.bulkDownload.button') {
    return 'Download';
  }
  if (key === 'cells.bulkDownload.starting') {
    return 'Preparing archive…';
  }
  if (key === 'cells.bulkDownload.progress') {
    return `Downloading archive · ${substitutions?.bytes} received`;
  }
  if (key === 'cells.bulkDownload.failed') {
    return 'Could not download the selected items. Select Download to try again.';
  }
  if (key === 'cells.bulkDownload.unavailable.forbidden') {
    return 'You do not have permission to download every selected item.';
  }
  if (key === 'cells.bulkDownload.unavailable.selection-unavailable') {
    return 'Some selected items are not available here. Refresh Shared Drive and select them again.';
  }
  if (key === 'cells.options.deletePermanently') {
    return 'Delete permanently';
  }
  if (key === 'cells.deletePermanentlyModal.headline') {
    return 'Delete permanently?';
  }
  if (key === 'cells.deletePermanentlyModal.button') {
    return 'Delete';
  }
  if (key === 'modalConfirmSecondary') {
    return 'Cancel';
  }
  if (key === 'cells.bulkDelete.confirmation.single') {
    return 'This will permanently delete the 1 selected item and any selected folder contents. This cannot be undone.';
  }
  if (key === 'cells.bulkDelete.confirmation.multiple') {
    return `This will permanently delete the ${substitutions?.count} selected items and any selected folder contents. This cannot be undone.`;
  }
  if (key === 'cells.bulkDelete.stillVisible') {
    return 'Selected items still appear in the Bin. The action remains blocked until they disappear.';
  }
  if (key === 'cells.bulkDelete.timedOut') {
    return 'Deletion is taking longer than expected. Refresh the Bin to check before taking further action.';
  }
  if (key === 'cells.bulkDelete.jobFailed') {
    return 'The delete job failed. Refresh the Bin to check the selected items.';
  }
  if (key === 'cells.bulkDelete.refreshFailed') {
    return 'Could not refresh the Bin. The delete outcome is still unknown.';
  }
  if (key === 'cells.bulkDelete.rejected') {
    return 'The delete request was rejected. Resolve the issue before trying again.';
  }
  if (key === 'cells.bulkAction.refresh') {
    return 'Refresh Bin';
  }
  if (key === 'cells.selection.moveToBin') {
    return 'Move to bin';
  }
  if (key === 'cells.bulkMoveToBin.confirmation.title') {
    return 'Move items to bin';
  }
  if (key === 'cells.bulkMoveToBin.confirmation.description.multiple') {
    return `${substitutions?.count} selected items will move to the recycle bin.`;
  }
  if (key === 'cells.bulkMoveToBin.confirmation.description.single') {
    return '1 selected item will move to the recycle bin.';
  }
  if (key === 'cells.bulkMoveToBin.destination') {
    return 'Bin';
  }
  if (key === 'cells.bulkMoveToBin.moving') {
    return `Moving ${substitutions?.count} selected items to Bin`;
  }
  if (key === 'cells.bulkMoveToBin.requestFailed') {
    return 'The request result is unknown. Refresh Drive and Bin before trying again.';
  }
  if (key === 'cells.bulkMoveToBin.partial') {
    return 'Some selected items may have moved. Refresh Drive and Bin before taking further action.';
  }
  if (key === 'cells.bulkMoveToBin.jobFailed') {
    return 'Some delete jobs failed or were interrupted. Refresh Drive and Bin to check the selected items.';
  }
  if (key === 'cells.bulkMoveToBin.statusUnknown') {
    return 'The job status could not be checked. Refresh Drive and Bin before taking further action.';
  }
  if (key === 'cells.bulkMoveToBin.refresh') {
    return 'Refresh Drive and Bin';
  }
  if (key === 'cells.bulkMoveToBin.refreshFailed') {
    return 'Could not refresh Drive and Bin. The result is still unknown.';
  }
  if (key === 'cells.bulkMoveToBin.confirmation.cancel') {
    return 'Cancel';
  }
  if (key === 'cells.bulkMoveToBin.confirmation.confirm') {
    return 'Move to Bin';
  }
  if (key === 'cells.moveNodeModal.moveTitle') {
    return 'Move to folder';
  }
  if (key === 'cells.moveNodeModal.createTitle') {
    return 'Create Folder';
  }
  if (key === 'cells.bulkMove.moveButton') {
    return 'Move';
  }
  if (key === 'cells.bulkMove.movingItems') {
    return `Moving ${substitutions?.count} items`;
  }
  if (key === 'cells.bulkMove.movedItems') {
    return `Moved ${substitutions?.count} items`;
  }
  if (key === 'cells.bulkMove.processing') {
    return 'Processing';
  }
  if (key === 'cells.bulkMove.completed') {
    return 'Move completed';
  }
  if (key === 'cells.uploadStatus.destination') {
    return `to ${substitutions?.destination}`;
  }
  if (key === 'cells.bulkMove.outcomeUnresolved') {
    return 'Unable to verify the move status. Refresh Shared Drive';
  }
  if (key === 'cells.bulkMove.requestFailed') {
    return 'The move request failed. Some items may have moved. Refresh Drive to check item locations before trying again.';
  }
  if (key === 'cells.bulkMove.finishedUnknown') {
    return 'The move job finished, but item locations are unknown. Refresh Drive to check before trying again.';
  }
  if (key === 'cells.bulkMove.allJobsFailed') {
    return 'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.';
  }
  if (key === 'cells.bulkMove.statusLookupUnknown') {
    return 'The move status could not be checked. Refresh Drive to check item locations before trying again.';
  }
  if (key === 'cells.bulkMove.partialMoveWarning') {
    return 'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.';
  }
  if (key === 'cells.bulkMove.selected') {
    return 'Selected';
  }
  if (key === 'cells.bulkMove.currentLocation') {
    return 'Current location';
  }
  if (key === 'cells.moveNodeModal.openFolder') {
    return `Open ${substitutions?.folderName}`;
  }
  if (key === 'cells.options.restore') {
    return 'Restore';
  }
  if (key === 'cells.bulkRestore.confirmation.title') {
    return 'Restore selected items?';
  }
  if (key === 'cells.bulkRestore.confirmation.button') {
    return 'Restore selected items';
  }
  if (key === 'cells.restoreRootNodeModal.file.headline') {
    return 'Restore file?';
  }
  if (key === 'cells.restoreRootNodeModal.file.description') {
    return 'This file {name} will be restored.';
  }
  if (key === 'cells.restoreRootNodeModal.button') {
    return 'Restore';
  }
  if (key === 'cells.restoreNestedNodeModal.file.headline') {
    return 'Restore file';
  }
  if (key === 'cells.bulkRestore.confirmation.multiple') {
    return `The ${substitutions?.count} items will be restored and available again to everyone in this conversation.`;
  }
  if (key === 'cells.restoreNestedNodeModal.button') {
    return 'Restore Parent Folder';
  }
  if (key === 'cells.restoreNestedNodeModal.description1') {
    return 'You can’t restore folders or files from a deleted folder.';
  }
  if (key === 'cells.restoreNestedNodeModal.description2') {
    return `The folder ${substitutions?.name} with all its files will be restored.`;
  }
  if (key === 'cells.restore.error') {
    return 'Something went wrong, please try again later and refresh the list.';
  }
  return translateForTest(key);
};

const conversationQualifiedId = {id: 'conversation-id', domain: 'example.com'};
const uploadStatusController = {
  snapshots: () => {
    return [];
  },
  subscribe: () => {
    return noop;
  },
} as unknown as SharedDriveUploadController;

const createNode = (overrides: Partial<CellNode>): CellNode => {
  return {
    id: 'node-id',
    path: 'node-name',
    name: 'Node name',
    sizeMb: '1 MB',
    sizeBytes: Maybe.nothing(),
    uploadedAtTimestamp: 0,
    owner: 'Owner',
    conversationName: 'Conversation',
    tags: [],
    presignedUrlExpiresAt: null,
    user: null,
    selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
    extension: '',
    type: CellNodeType.FOLDER,
    ...overrides,
  };
};

const createDataTransfer = (files: readonly File[]): DataTransfer => {
  return {
    dropEffect: 'none',
    files,
    types: ['Files'],
  } as unknown as DataTransfer;
};

const renderCellsTable = ({
  folderPath = 'conversation-id@example.com/Marketing/images',
  onDropFilesToFolder = jest.fn(),
  onDropReadError = jest.fn(),
  onFolderDropTargetChange = jest.fn(),
  folderDropResetKey,
  selectionEnabled = true,
  selectionScopeKey = 'conversation:/files',
  resetStatusOnScopeChange = false,
  isBulkRestoreEnabled = true,
  isBulkDownloadEnabled = previewDefaultEnabledStartupFeatureToggleNames.includes(driveBulkDownloadFeatureToggleName),
  cellsRepository = {} as CellsRepository,
  initialNodes,
  selfUserDriveRole = CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
  onRefresh = jest.fn(),
  onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true),
  onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true),
  onRefreshAfterEmptyBinOutcome = jest.fn().mockResolvedValue(true),
  clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n}),
  random = () => {
    return 0.5;
  },
  selectionBarAnchor = document.body,
  themeId = THEME_ID.DEFAULT,
}: {
  readonly folderPath?: string;
  readonly onDropFilesToFolder?: (files: readonly File[], uploadPath: string) => void;
  readonly onDropReadError?: () => void;
  readonly onFolderDropTargetChange?: (folderName: string | null) => void;
  readonly folderDropResetKey?: number;
  readonly selectionEnabled?: boolean;
  readonly selectionScopeKey?: string;
  readonly resetStatusOnScopeChange?: boolean;
  readonly isBulkRestoreEnabled?: boolean;
  readonly isBulkDownloadEnabled?: boolean;
  readonly cellsRepository?: CellsRepository;
  readonly initialNodes?: CellNode[];
  readonly onRefresh?: () => void;
  readonly onRefreshAndReportSuccess?: () => Promise<boolean>;
  readonly onRefreshAfterBulkMoveToBinOutcome?: () => Promise<boolean>;
  readonly onRefreshAfterEmptyBinOutcome?: () => Promise<boolean>;
  readonly selfUserDriveRole?: CellsSelfUserDriveRole;
  readonly clock?: ReturnType<typeof createDeterministicClock>;
  readonly random?: () => number;
  readonly selectionBarAnchor?: HTMLElement | null;
  readonly themeId?: THEME_ID;
} = {}): {
  file: CellNode;
  folder: CellNode;
  onDropFilesToFolder: (files: readonly File[], uploadPath: string) => void;
  onDropReadError: () => void;
  onFolderDropTargetChange: (folderName: string | null) => void;
  unmount: () => void;
  rerenderWithResetKey: (resetKey: number) => void;
  rerenderWithSelectionScope: (scopeKey: string, isSelectionEnabled?: boolean) => void;
  rerenderWithNodes: (nodes: CellNode[]) => void;
  hideTable: () => void;
  showTable: () => void;
} => {
  const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  const wrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: translateSelectionForTest,
      fireAndForgetInvoker,
      clock,
      isFeatureToggleEnabled: featureToggleName => {
        return (
          (isBulkRestoreEnabled && featureToggleName === driveBulkRestoreFeatureToggleName) ||
          (isBulkDownloadEnabled && featureToggleName === driveBulkDownloadFeatureToggleName)
        );
      },
    }),
  );
  const folder = createNode({id: 'folder-id', name: 'Marketing images', path: folderPath});
  const file = createNode({
    id: 'file-id',
    name: 'Wire logs.pdf',
    path: 'Wire logs.pdf',
    type: CellNodeType.FILE,
    extension: 'pdf',
  });

  const renderTable = (
    resetKey = folderDropResetKey,
    scopeKey = selectionScopeKey,
    isSelectionEnabled = selectionEnabled,
    nodes = initialNodes ?? [folder, file],
    isTableVisible = true,
  ): ReactElement => {
    return (
      <ThemeProvider theme={themes[themeId]}>
        <SharedDriveUploadStatusProvider
          resetOnScopeChange={resetStatusOnScopeChange ? Maybe.just(scopeKey) : Maybe.nothing()}
        >
          <CellsSelfUserDriveRoleProvider selfUserDriveRole={selfUserDriveRole}>
            {scopeKey === 'conversation:/bin' && (
              <CellsEmptyBinAction
                cellsRepository={cellsRepository}
                conversationQualifiedId={conversationQualifiedId}
                getCurrentCellsPath={() => {
                  return 'recycle_bin';
                }}
                onRefreshAfterEmptyBinOutcome={onRefreshAfterEmptyBinOutcome}
                onEmptyBinSubmitted={jest.fn()}
                onInProgressChange={jest.fn()}
              />
            )}
            {isTableVisible && (
              <CellsTable
                nodes={nodes}
                isNodesLoading={false}
                cellsRepository={cellsRepository}
                conversation={{} as Conversation}
                conversationQualifiedId={conversationQualifiedId}
                conversationName="Conversation"
                onRefresh={onRefresh}
                onRefreshAndReportSuccess={onRefreshAndReportSuccess}
                onRefreshAfterBulkMoveToBinOutcome={onRefreshAfterBulkMoveToBinOutcome}
                onFolderDropTargetChange={onFolderDropTargetChange}
                onDropFilesToFolder={onDropFilesToFolder}
                onDropReadError={onDropReadError}
                folderDropResetKey={resetKey}
                getDirectionFor={() => {
                  return undefined;
                }}
                isSortingEnabled
                onToggleSort={jest.fn()}
                selectionEnabled={isSelectionEnabled}
                selectionScopeKey={scopeKey}
                selectionBarAnchor={selectionBarAnchor}
                random={random}
              />
            )}
          </CellsSelfUserDriveRoleProvider>
          <SharedDriveUploadStatusPopupHost
            controller={uploadStatusController}
            conversationQualifiedId={`${conversationQualifiedId.id}@${conversationQualifiedId.domain}`}
            isEnabled
            isFileTabActive
          />
          <PrimaryModalComponent translate={translateSelectionForTest} fireAndForgetInvoker={fireAndForgetInvoker} />
        </SharedDriveUploadStatusProvider>
      </ThemeProvider>
    );
  };

  const {rerender, unmount} = render(renderTable(), {wrapper});

  return {
    file,
    folder,
    onDropFilesToFolder,
    onDropReadError,
    onFolderDropTargetChange,
    unmount,
    hideTable: () => {
      return rerender(
        renderTable(folderDropResetKey, selectionScopeKey, selectionEnabled, initialNodes ?? [folder, file], false),
      );
    },
    showTable: () => {
      return rerender(renderTable());
    },
    rerenderWithResetKey: (resetKey: number) => {
      return rerender(renderTable(resetKey));
    },
    rerenderWithSelectionScope: (scopeKey: string, isSelectionEnabled = selectionEnabled) => {
      return rerender(renderTable(folderDropResetKey, scopeKey, isSelectionEnabled));
    },
    rerenderWithNodes: (nodes: CellNode[]) => {
      return rerender(renderTable(folderDropResetKey, selectionScopeKey, selectionEnabled, nodes));
    },
  };
};

describe('CellsTable selection', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'ReadableStream', {
      configurable: true,
      writable: true,
      value: NodeReadableStream,
    });
  });

  afterAll(() => {
    if (originalReadableStreamDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, 'ReadableStream');
      return;
    }
    Object.defineProperty(globalThis, 'ReadableStream', originalReadableStreamDescriptor);
  });

  it.each([true, false])('only offers Download when its feature flag is ON: %s', async isBulkDownloadEnabled => {
    const user = userEvent.setup();
    renderCellsTable({isBulkDownloadEnabled});
    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    if (isBulkDownloadEnabled) {
      expect(screen.getByRole('button', {name: 'Download'})).toBeEnabled();
    } else {
      expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();
    }
  });

  it('keeps a failed download status when the selection changes and downloads the new selection', async () => {
    const user = userEvent.setup();
    const downloadSelectionArchive = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(createArchiveStream());
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    try {
      renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Download'}));
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not download');
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
      expect(screen.getByRole('alert')).toHaveTextContent('Could not download');
      expect(screen.getByRole('button', {name: 'Download'})).toBeEnabled();
      await user.click(screen.getByRole('button', {name: 'Download'}));
      await waitFor(() => {
        return expect(downloadBlob).toHaveBeenCalledTimes(1);
      });
      expect(downloadSelectionArchive.mock.calls[1][0].paths).toEqual(['Wire logs.pdf']);
    } finally {
      downloadBlob.mockRestore();
    }
  });

  it('discards an archive that fails after chunks arrive and allows explicit retry', async () => {
    const user = userEvent.setup();
    let failStream: () => void = noop;
    const source = new NodeReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        failStream = () => {
          return controller.error(new Error('connection lost'));
        };
      },
    }) as unknown as ReadableStream<Uint8Array>;
    const downloadSelectionArchive = jest
      .fn()
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce(createArchiveStream());
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    try {
      renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Download'}));
      expect(await screen.findByText('Downloading archive · 2 B received')).toBeInTheDocument();
      act(() => {
        return failStream();
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not download');
      expect(downloadBlob).not.toHaveBeenCalled();
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', {name: 'Move'})).toBeEnabled();
      expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeEnabled();
      await user.click(screen.getByRole('button', {name: 'Download'}));
      await waitFor(() => {
        return expect(downloadBlob).toHaveBeenCalledTimes(1);
      });
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(2);
    } finally {
      downloadBlob.mockRestore();
    }
  });

  it.each(['finish', 'fail'] as const)(
    'cancels a partial ZIP from the collapsed popup and restarts before stream cleanup settles: %s',
    async outcome => {
      const user = userEvent.setup();
      let finishCancellation: () => void = noop;
      const cancelStream = jest.fn(() => {
        return new Promise<void>((resolve, reject) => {
          finishCancellation = () => {
            if (outcome === 'fail') {
              reject(new Error('late cancellation failure'));
            } else {
              resolve();
            }
          };
        });
      });
      const source = new NodeReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
        },
        cancel: cancelStream,
      });
      const downloadSelectionArchive = jest
        .fn()
        .mockResolvedValueOnce(source)
        .mockResolvedValueOnce(createArchiveStream());
      const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
      try {
        renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});
        await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
        await user.click(screen.getByRole('button', {name: 'Download'}));
        expect(await screen.findByText('Downloading archive · 2 B received')).toBeInTheDocument();
        const {abortController} = downloadSelectionArchive.mock.calls[0][0];
        await user.click(screen.getByRole('button', {name: 'cells.uploadStatus.collapse'}));
        const cancel = screen.getByRole('button', {name: 'conversationAssetUploadCancel'});
        cancel.focus();
        await user.keyboard('{Enter}');

        expect(abortController.signal.aborted).toBe(true);
        expect(cancelStream).toHaveBeenCalledTimes(1);
        expect(downloadBlob).not.toHaveBeenCalled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
        expect(screen.queryByText('Conversation.zip')).not.toBeInTheDocument();
        expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
        expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeEnabled();
        expect(screen.getByRole('button', {name: 'Move'})).toBeEnabled();
        expect(screen.getByRole('button', {name: 'Move to bin'})).toBeEnabled();
        expect(screen.getByRole('button', {name: 'Clear selection'})).toBeEnabled();
        expect(screen.getByRole('button', {name: 'Download'})).toBeEnabled();

        await user.click(screen.getByRole('button', {name: 'Download'}));
        await waitFor(() => {
          expect(downloadBlob).toHaveBeenCalledTimes(1);
        });
        expect(downloadSelectionArchive.mock.calls[1][0].paths).toEqual(
          downloadSelectionArchive.mock.calls[0][0].paths,
        );
        expect(downloadSelectionArchive.mock.calls[1][0].abortController.signal.aborted).toBe(false);
        expect(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'})).toBeEnabled();
        expect(screen.queryByRole('button', {name: 'conversationAssetUploadCancel'})).not.toBeInTheDocument();

        await act(async () => {
          finishCancellation();
        });
        expect(downloadBlob).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('cells.bulkDownload.completed');
      } finally {
        finishCancellation();
        downloadBlob.mockRestore();
      }
    },
  );

  it.each(['Move', 'Move to bin'])('blocks Download while the %s confirmation is open', async action => {
    const user = userEvent.setup();
    const downloadSelectionArchive = jest.fn();
    renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});
    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: action}));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Download'})).toBeDisabled();
    expect(downloadSelectionArchive).not.toHaveBeenCalled();
  });

  it('downloads selected files and folders and keeps completion in the status popup', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/team/Shared%20Drive/Reports';
    const user = userEvent.setup();
    const downloadSelectionArchive = jest.fn().mockImplementation(async () => {
      return createArchiveStream();
    });
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    const cellsRepository = {downloadSelectionArchive} as unknown as CellsRepository;
    const nodes = [
      createNode({
        id: 'folder-id',
        name: 'Folder',
        path: 'team/Shared Drive/Reports/Folder',
        type: CellNodeType.FOLDER,
      }),
      createNode({
        id: 'file-id',
        name: 'Report.pdf',
        path: 'team/Shared Drive/Reports/Report.pdf',
        type: CellNodeType.FILE,
      }),
    ];

    try {
      const table = renderCellsTable({cellsRepository, initialNodes: nodes});
      await user.click(screen.getByRole('checkbox', {name: 'Select Folder'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Report.pdf'}));
      await user.click(screen.getByRole('button', {name: 'Download'}));

      await waitFor(() => {
        expect(downloadSelectionArchive).toHaveBeenCalledWith({
          paths: ['team/Shared Drive/Reports/Folder', 'team/Shared Drive/Reports/Report.pdf'],
          archiveParentPath: 'team/Shared Drive/Reports',
          abortController: expect.any(AbortController),
        });
      });
      await waitFor(() => {
        expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'Conversation.zip', 'application/zip');
      });
      expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', {name: 'Select Folder'})).not.toBeChecked();
      expect(screen.getByRole('checkbox', {name: 'Select Report.pdf'})).not.toBeChecked();
      table.hideTable();
      expect(screen.getByRole('status')).toHaveTextContent('cells.bulkDownload.completed');
      expect(screen.getByText('cells.bulkDownload.completed')).toBeInTheDocument();
      expect(screen.getByText('Conversation.zip')).toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
      expect(screen.queryByText('Conversation.zip')).not.toBeInTheDocument();
    } finally {
      downloadBlob.mockRestore();
      window.location.hash = originalHash;
    }
  });

  it('explains and blocks download when one selected item is not permitted', async () => {
    const user = userEvent.setup();
    const downloadSelectionArchive = jest.fn().mockResolvedValue(createArchiveStream());
    const nodes = [
      createNode({id: 'allowed-file', name: 'Allowed.txt', type: CellNodeType.FILE}),
      createNode({
        id: 'denied-folder',
        name: 'Restricted folder',
        type: CellNodeType.FOLDER,
        selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
      }),
    ];
    renderCellsTable({
      cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository,
      initialNodes: nodes,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Allowed.txt'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Restricted folder'}));

    expect(screen.getByText('You do not have permission to download every selected item.')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Download'})).toBeDisabled();
    expect(downloadSelectionArchive).not.toHaveBeenCalled();
  });

  it('reports byte progress and blocks another start until the archive is prepared', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/team/Shared%20Drive';
    const user = userEvent.setup();
    let receiveMoreBytes = (): void => {
      return undefined;
    };
    let closeSource: (() => void) | undefined;
    const stream = new NodeReadableStream<Uint8Array>(
      {
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
          receiveMoreBytes = () => {
            return controller.enqueue(new Uint8Array([3, 4, 5]));
          };
          closeSource = () => {
            return controller.close();
          };
        },
      },
      {highWaterMark: 0},
    ) as unknown as ReadableStream<Uint8Array>;
    const downloadSelectionArchive = jest.fn().mockResolvedValue(stream);
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);

    try {
      renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      const downloadButton = screen.getByRole('button', {name: 'Download'});
      downloadButton.focus();
      expect(downloadButton).toHaveFocus();
      await user.keyboard('{Enter}');

      expect(await screen.findByText('Downloading archive · 2 B received')).toBeInTheDocument();
      expect(screen.getByRole('button', {name: 'Download'})).toBeDisabled();
      expect(screen.getByRole('button', {name: 'Move'})).toBeDisabled();
      expect(screen.getByRole('button', {name: 'Move to bin'})).toBeDisabled();
      expect(screen.getByRole('button', {name: 'Clear selection'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
      const progress = screen.getByText('Downloading archive · 2 B received');
      expect(screen.getByRole('listitem')).toHaveTextContent('Conversation.zip');
      expect(within(screen.getByRole('group', {name: 'Download'})).getByRole('status')).toHaveTextContent('Download');
      expect(screen.getByRole('progressbar', {name: 'Conversation.zip'})).toHaveAttribute(
        'aria-valuetext',
        'Downloading archive · 2 B received',
      );
      expect(progress.closest('[data-uie-name="shared-drive-upload-status-popup"]')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', {name: 'Move'}));
      fireEvent.click(screen.getByRole('button', {name: 'Move to bin'}));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('row', {name: /Marketing images/})).toHaveAttribute('draggable', 'false');
      act(() => {
        return receiveMoreBytes();
      });
      expect(await screen.findByText('Downloading archive · 5 B received')).toBeInTheDocument();
      expect(screen.getByRole('progressbar', {name: 'Conversation.zip'})).toHaveAttribute(
        'aria-valuetext',
        'Downloading archive · 5 B received',
      );
      expect(screen.queryByRole('button', {name: 'fileCardDefaultCloseButtonLabel'})).not.toBeInTheDocument();
      closeSource?.();
      await waitFor(() => {
        expect(downloadBlob).toHaveBeenCalledTimes(1);
      });
      expect(screen.queryByText('Downloading archive · 2 B received')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(1);
    } finally {
      downloadBlob.mockRestore();
      window.location.hash = originalHash;
    }
  });

  it('ignores duplicate starts and aborts the active request when the table unmounts', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/team/Shared%20Drive';
    const user = userEvent.setup();
    let resolveArchive: ((stream: ReadableStream<Uint8Array>) => void) | undefined;
    const downloadSelectionArchive = jest.fn((_: Parameters<CellsRepository['downloadSelectionArchive']>[0]) => {
      return new Promise<ReadableStream<Uint8Array>>(resolve => {
        resolveArchive = resolve;
      });
    });
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    const table = renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});

    try {
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      const downloadButton = screen.getByRole('button', {name: 'Download'});
      await act(async () => {
        fireEvent.click(downloadButton);
        fireEvent.click(downloadButton);
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(downloadSelectionArchive).toHaveBeenCalledTimes(1);
      });
      expect(
        screen.queryByText('Could not download the selected items. Select Download to try again.'),
      ).not.toBeInTheDocument();
      expect(screen.getByText('Conversation.zip')).toBeInTheDocument();
      const {abortController} = downloadSelectionArchive.mock.calls[0][0];

      table.hideTable();
      expect(screen.queryByText('Conversation.zip')).not.toBeInTheDocument();
      expect(abortController?.signal.aborted).toBe(true);
      await act(async () => {
        resolveArchive?.(createArchiveStream());
        await Promise.resolve();
      });
      expect(downloadBlob).not.toHaveBeenCalled();
      expect(screen.queryByText('Conversation.zip')).not.toBeInTheDocument();
    } finally {
      downloadBlob.mockRestore();
      window.location.hash = originalHash;
    }
  });

  it('shows a failure and keeps the selection available for an explicit retry', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/team/Shared%20Drive';
    const user = userEvent.setup();
    const downloadSelectionArchive = jest
      .fn()
      .mockRejectedValueOnce(new Error('connection failed'))
      .mockResolvedValueOnce(createArchiveStream());
    const downloadBlob = jest.spyOn(utilities, 'downloadBlob').mockReturnValue(0);
    renderCellsTable({cellsRepository: {downloadSelectionArchive} as unknown as CellsRepository});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    try {
      await user.click(screen.getByRole('button', {name: 'Download'}));

      expect(
        await screen.findByText('Could not download the selected items. Select Download to try again.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Could not download');
      expect(screen.getByRole('button', {name: 'Download'})).toBeEnabled();
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(1);
      expect(downloadBlob).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', {name: 'Download'}));
      await waitFor(() => {
        return expect(downloadBlob).toHaveBeenCalledTimes(1);
      });
      expect(downloadSelectionArchive).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      downloadBlob.mockRestore();
      window.location.hash = originalHash;
    }
  });

  it('does not offer bulk download in the Bin or search selection contexts', async () => {
    const originalHash = window.location.hash;
    const user = userEvent.setup();

    try {
      window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
      const binTable = renderCellsTable({
        selectionScopeKey: 'conversation:/bin',
        initialNodes: [createNode({id: 'bin-file'})],
      });
      await user.click(screen.getByRole('checkbox', {name: 'Select Node name'}));
      expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();

      binTable.unmount();
      window.location.hash = '#/conversation/conversation-id@example.com/files/team/Shared%20Drive/search';
      renderCellsTable({selectionEnabled: false});
      expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('hides page and row selection for a viewer', () => {
    renderCellsTable({selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER});

    expect(screen.getByRole('row', {name: /Marketing images/})).toBeInTheDocument();
    expect(screen.getByRole('row', {name: /Wire logs.pdf/})).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select all items on this page'})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select Marketing images'})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select Wire logs.pdf'})).not.toBeInTheDocument();
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])('aligns page and row selection checkboxes in the %s theme', themeId => {
    renderCellsTable({themeId});

    const selectionHeader = screen.getAllByRole('columnheader')[0];
    const firstSelectionCell = screen.getAllByRole('cell')[0];

    expect(getComputedStyle(selectionHeader).paddingLeft).toBe(getComputedStyle(firstSelectionCell).paddingLeft);
  });

  it('selects and deselects every item on the current page', () => {
    renderCellsTable();

    const selectAllCheckbox = screen.getByRole('checkbox', {name: 'Select all items on this page'});
    expect(selectAllCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    expect(selectAllCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeChecked();
    expect(within(screen.getByRole('status')).getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).not.toBeChecked();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])('selects all current-page items in the %s theme', themeId => {
    renderCellsTable({themeId});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeChecked();
  });

  it.each([1, 25])('selects and clears all %s items on the current page', pageSize => {
    const pageItems = Array.from({length: pageSize}, (_, index) => {
      return createNode({
        id: `page-item-${index}`,
        name: `Page item ${index}`,
        type: CellNodeType.FILE,
      });
    });
    renderCellsTable({initialNodes: pageItems});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.getByText(`${pageSize} selected`)).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('checkbox')
        .slice(1)
        .every(checkbox => {
          return (checkbox as HTMLInputElement).checked;
        }),
    ).toBe(true);

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('limits select all to the currently displayed page after page and page-size changes', () => {
    const firstPage = [
      createNode({id: 'first-page-file', name: 'First page file', type: CellNodeType.FILE}),
      createNode({id: 'first-page-folder', name: 'First page folder', type: CellNodeType.FOLDER}),
    ];
    const secondPage = [
      createNode({id: 'second-page-file', name: 'Second page file', type: CellNodeType.FILE}),
      createNode({id: 'second-page-folder', name: 'Second page folder', type: CellNodeType.FOLDER}),
      createNode({id: 'second-page-extra', name: 'Second page extra', type: CellNodeType.FILE}),
    ];
    const {rerenderWithNodes} = renderCellsTable({initialNodes: firstPage});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    rerenderWithNodes(secondPage);

    expect(screen.queryByText('2 selected')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select all items on this page'}));

    expect(screen.getByText('3 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Second page file'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Second page folder'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Second page extra'})).toBeChecked();
    expect(screen.queryByRole('checkbox', {name: 'Select First page file'})).not.toBeInTheDocument();
  });

  it('shows the precise total for selected files and clears it with the selection', () => {
    const files = [
      createNode({id: 'first-file', name: 'First file', type: CellNodeType.FILE, sizeBytes: Maybe.just(104857600)}),
      createNode({id: 'second-file', name: 'Second file', type: CellNodeType.FILE, sizeBytes: Maybe.just(129918566)}),
    ];
    renderCellsTable({initialNodes: files});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select First file'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Second file'}));

    expect(within(screen.getByRole('status')).getByText('2 selected')).toBeInTheDocument();
    expect(within(screen.getByRole('status')).getByText('223.9 MB')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Move'})).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'Clear selection'}));
    expect(screen.queryByText('223.9 MB')).not.toBeInTheDocument();
  });

  it('omits the total when the selected files would overflow a safe integer', () => {
    const files = [
      createNode({
        id: 'first-file',
        name: 'First file',
        type: CellNodeType.FILE,
        sizeBytes: Maybe.just(Number.MAX_SAFE_INTEGER),
      }),
      createNode({id: 'second-file', name: 'Second file', type: CellNodeType.FILE, sizeBytes: Maybe.just(1)}),
    ];
    renderCellsTable({initialNodes: files});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select First file'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Second file'}));

    expect(within(screen.getByRole('status')).getByText('2 selected')).toBeInTheDocument();
    expect(within(screen.getByRole('status')).queryByText(/\d+(\.\d+)? (B|KB|MB|GB)/)).not.toBeInTheDocument();
  });

  it.each([
    {label: 'a folder', node: createNode({id: 'folder', type: CellNodeType.FOLDER, sizeBytes: Maybe.just(1048576)})},
    {label: 'a file with unknown size', node: createNode({id: 'unknown', type: CellNodeType.FILE})},
  ])('omits the selected size when the selection contains $label', ({node}) => {
    renderCellsTable({initialNodes: [node]});

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Node name'}));

    const selectionStatus = screen.getByRole('status');
    expect(within(selectionStatus).getByText('1 selected')).toBeInTheDocument();
    expect(within(selectionStatus).queryByText(/\d+(\.\d+)? (B|KB|MB|GB)/)).not.toBeInTheDocument();
  });

  it('opens a captured mixed-selection confirmation and cancels without deleting', async () => {
    const user = userEvent.setup();
    const repository = {deleteNodes: jest.fn()} as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));

    const confirmation = await screen.findByRole('dialog');
    expect(within(confirmation).getByRole('heading', {name: 'Move items to bin'})).toBeInTheDocument();
    expect(within(confirmation).getByText('2 selected items will move to the recycle bin.')).toBeInTheDocument();

    await user.click(within(confirmation).getByRole('button', {name: 'Cancel'}));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(repository.deleteNodes).not.toHaveBeenCalled();
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });

  it('revalidates delete permission when confirming the captured selection', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn();
    const view = renderCellsTable({cellsRepository: {deleteNodes} as unknown as CellsRepository});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    view.rerenderWithNodes([{...view.folder, selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER}, view.file]);
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    expect(deleteNodes).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('submits the captured selection once with existing non-permanent batch semantics', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockResolvedValue({Status: 'Performed'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    const repository = {deleteNodes} as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, onRefreshAfterBulkMoveToBinOutcome});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    await waitFor(() => {
      expect(deleteNodes).toHaveBeenCalledTimes(1);
    });
    expect(deleteNodes).toHaveBeenCalledWith({uuids: ['folder-id', 'file-id'], permanently: false});
    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
  });

  it('closes the confirmation and reports pending status without allowing duplicate submissions', async () => {
    const user = userEvent.setup();
    let resolveDelete: (response: {Status: string}) => void = () => {
      return undefined;
    };
    const pendingDelete = new Promise<{Status: string}>(resolve => {
      resolveDelete = resolve;
    });
    const deleteNodes = jest.fn().mockReturnValue(pendingDelete);
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    expect(within(confirmation).getByText('1 selected item will move to the recycle bin.')).toBeInTheDocument();
    const confirmButton = within(confirmation).getByRole('button', {name: 'Move to Bin'});
    await user.click(confirmButton);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Moving 1 selected items to Bin')).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', {name: 'Download'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Move to bin'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Move'})).toBeDisabled();
    expect(deleteNodes).toHaveBeenCalledTimes(1);

    resolveDelete({Status: 'Performed'});
    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
  });

  it('does not apply a pending result to a newly navigated selection scope', async () => {
    const user = userEvent.setup();
    let resolveDelete: (response: {Status: string}) => void = () => {
      return undefined;
    };
    const pendingDelete = new Promise<{Status: string}>(resolve => {
      resolveDelete = resolve;
    });
    const deleteNodes = jest.fn().mockReturnValue(pendingDelete);
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    const view = renderCellsTable({
      cellsRepository: {deleteNodes} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));
    view.rerenderWithSelectionScope('conversation:/files/subfolder');

    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
    resolveDelete({Status: 'Performed'});

    await waitFor(() => {
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeEnabled();
    });
    expect(deleteNodes).toHaveBeenCalledTimes(1);
    expect(onRefreshAfterBulkMoveToBinOutcome).not.toHaveBeenCalled();
  });

  it('keeps other moves locked after changing folders until Move to Bin finishes', async () => {
    const user = userEvent.setup();
    let resolveDelete: (response: {Status: string}) => void = () => {
      return undefined;
    };
    const pendingDelete = new Promise<{Status: string}>(resolve => {
      resolveDelete = resolve;
    });
    const deleteNodes = jest.fn().mockReturnValue(pendingDelete);
    const view = renderCellsTable({cellsRepository: {deleteNodes} as unknown as CellsRepository});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Move to Bin'}));
    view.rerenderWithSelectionScope('conversation:/files/another-folder');

    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
    expect(screen.getByRole('row', {name: /Wire logs\.pdf/})).toHaveAttribute('draggable', 'false');
    expect(deleteNodes).toHaveBeenCalledTimes(1);

    resolveDelete({Status: 'Performed'});
    await waitFor(() => {
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeEnabled();
    });
  });

  it('does not retry the batch mutation after a request error', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockRejectedValue(new Error('network unavailable'));
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
    expect(deleteNodes).toHaveBeenCalledTimes(1);
    expect(deleteNodes).toHaveBeenCalledWith({uuids: ['folder-id'], permanently: false});
  });

  it('keeps the selection locked when refreshing the action outcome fails', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockResolvedValue({Status: 'Performed'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    const refreshButton = await screen.findByRole('button', {name: 'Refresh Drive and Bin'});
    expect(screen.getByText('Could not refresh Drive and Bin. The result is still unknown.')).toBeInTheDocument();
    await user.click(refreshButton);

    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(2);
    });
    expect(deleteNodes).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Could not refresh Drive and Bin. The result is still unknown.')).not.toBeInTheDocument();
  });

  it('polls delete background jobs and refreshes after they finish', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest.fn().mockResolvedValue({Status: 'Finished'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
    expect(deleteNodes).toHaveBeenCalledTimes(1);
    expect(getBackgroundActionInfo).toHaveBeenCalledWith({name: 'delete', jobUuid: 'delete-job'});
  });

  it('completes a move-to-bin job after leaving the Files table', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    const table = renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Move to Bin'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });

    table.hideTable();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
      });
    });

    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    expect(onRefreshAfterBulkMoveToBinOutcome).not.toHaveBeenCalled();
    table.showTable();
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
  });

  it('refreshes an already open Bin when a move-to-bin job finishes', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    const onRefreshAfterEmptyBinOutcome = jest.fn().mockResolvedValue(true);
    const table = renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
      onRefreshAfterEmptyBinOutcome,
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Move to Bin'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    table.rerenderWithSelectionScope('conversation:/bin');
    expect(onRefreshAfterEmptyBinOutcome).not.toHaveBeenCalled();
    expect(screen.getByText('Moving 1 selected items to Bin')).toBeInTheDocument();

    await act(async () => {
      clock.advanceByMilliseconds(1000);
    });
    await waitFor(() => {
      expect(onRefreshAfterEmptyBinOutcome).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Moving 1 selected items to Bin')).not.toBeInTheDocument();
    expect(onRefreshAfterBulkMoveToBinOutcome).not.toHaveBeenCalled();
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('starts move-to-bin observation when the request settles after leaving Files', async () => {
    const user = userEvent.setup();
    const request = Promise.withResolvers<Awaited<ReturnType<CellsRepository['deleteNodes']>>>();
    const deleteNodes = jest.fn().mockReturnValue(request.promise);
    const getBackgroundActionInfo = jest.fn().mockResolvedValue({Status: 'Finished'});
    const table = renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Move to Bin'}));
    table.hideTable();

    await act(async () => {
      request.resolve({
        Status: RestActionStatus.Background,
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      });
      await request.promise;
    });

    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
  });

  it('retries failed Move to Bin status reads with jittered backoff without repeating the delete', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest
      .fn()
      .mockRejectedValueOnce(new Error('temporary status lookup failure'))
      .mockRejectedValueOnce(new Error('another status lookup failure'))
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
      clock,
      random: () => {
        return 0;
      },
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      clock.advanceByMilliseconds(749);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    await act(async () => {
      clock.advanceByMilliseconds(1499);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);

    await act(async () => {
      clock.advanceByMilliseconds(1);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(3);
    await act(async () => {
      clock.advanceByMilliseconds(999);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(3);
    await act(async () => {
      clock.advanceByMilliseconds(1);
    });
    expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(4);
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('keeps polling a running Move to Bin job after ten checks until it finishes', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest.fn().mockResolvedValue({Status: 'Finished'});
    for (let check = 0; check < 15; check += 1) {
      getBackgroundActionInfo.mockResolvedValueOnce({Status: 'Running'});
    }
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });

    for (let check = 2; check <= 15; check += 1) {
      await act(async () => {
        clock.advanceByMilliseconds(1000);
      });
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(check);
      expect(onRefreshAfterBulkMoveToBinOutcome).not.toHaveBeenCalled();
    }
    expect(screen.getByText('Moving 1 selected items to Bin')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Refresh Drive and Bin'})).not.toBeInTheDocument();

    await act(async () => {
      clock.advanceByMilliseconds(1000);
    });
    expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Moving 1 selected items to Bin')).not.toBeInTheDocument();
    await act(async () => {
      clock.advanceByMilliseconds(60000);
    });

    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(16);
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('stops checking unknown Move to Bin jobs after five retries without repeating the delete', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
    });
    const getBackgroundActionInfo = jest.fn().mockResolvedValue({Status: 'Unknown'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(false);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    for (let retry = 0; retry < 5; retry += 1) {
      await act(async () => {
        clock.advanceByMilliseconds(1000 * 2 ** retry);
      });
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(retry + 2);
    }
    expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Could not refresh Drive and Bin. The result is still unknown.')).toBeInTheDocument();
    await act(async () => {
      clock.advanceByMilliseconds(60000);
    });
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(6);
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      outcome: 'partial',
      statuses: ['Finished', 'Error'],
      message: 'Some selected items may have moved. Refresh Drive and Bin before taking further action.',
    },
    {
      outcome: 'failed',
      statuses: ['Error', 'Interrupted'],
      message: 'Some delete jobs failed or were interrupted. Refresh Drive and Bin to check the selected items.',
    },
    {
      outcome: 'request-failed',
      statuses: [],
      message: 'The request result is unknown. Refresh Drive and Bin before trying again.',
    },
  ])(
    'keeps the $outcome warning through failed automatic and manual refreshes',
    async ({outcome, statuses, message}) => {
      const user = userEvent.setup();
      const deleteNodes = jest.fn();
      if (outcome === 'request-failed') {
        deleteNodes.mockRejectedValue(new Error('request result unavailable'));
      } else {
        deleteNodes.mockResolvedValue({
          Status: 'Background',
          BackgroundActions: statuses.map((_, index) => {
            return {Name: 'delete', JobUuid: `delete-job-${index}`};
          }),
        });
      }
      const getBackgroundActionInfo = jest.fn();
      for (const status of statuses) {
        getBackgroundActionInfo.mockResolvedValueOnce({Status: status});
      }
      const onRefreshAfterBulkMoveToBinOutcome = jest
        .fn()
        .mockResolvedValueOnce(false)
        .mockRejectedValueOnce(new Error('refresh unavailable'))
        .mockResolvedValueOnce(true);
      renderCellsTable({
        cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
        onRefreshAfterBulkMoveToBinOutcome,
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Move to bin'}));
      const confirmation = await screen.findByRole('dialog');
      await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move to bin'})).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: 'Refresh Drive and Bin'}));
      await waitFor(() => {
        expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(2);
      });
      expect(screen.getByText(message)).toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: 'Refresh Drive and Bin'}));
      await waitFor(() => {
        expect(screen.queryByText(message)).not.toBeInTheDocument();
      });
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(3);
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(statuses.length);
      expect(deleteNodes).toHaveBeenCalledTimes(1);
    },
  );

  it('reports a partial outcome when only some background Move to Bin jobs finish', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [
        {Name: 'delete', JobUuid: 'finished-job'},
        {Name: 'delete', JobUuid: 'failed-job'},
      ],
    });
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Finished'})
      .mockResolvedValueOnce({Status: 'Error'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValue(true);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(
        'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.',
      ),
    ).toBeInTheDocument();
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed-job outcome visible when its automatic refresh fails', async () => {
    const user = userEvent.setup();
    const deleteNodes = jest.fn().mockResolvedValue({
      Status: 'Background',
      BackgroundActions: [
        {Name: 'delete', JobUuid: 'failed-job'},
        {Name: 'delete', JobUuid: 'interrupted-job'},
      ],
    });
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Error'})
      .mockResolvedValueOnce({Status: 'Interrupted'});
    const onRefreshAfterBulkMoveToBinOutcome = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderCellsTable({
      cellsRepository: {deleteNodes, getBackgroundActionInfo} as unknown as CellsRepository,
      onRefreshAfterBulkMoveToBinOutcome,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move to bin'}));
    const confirmation = await screen.findByRole('dialog');
    await user.click(within(confirmation).getByRole('button', {name: 'Move to Bin'}));

    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(
        'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Some delete jobs failed or were interrupted. Refresh Drive and Bin to check the selected items.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Refresh Drive and Bin'}));
    await waitFor(() => {
      expect(onRefreshAfterBulkMoveToBinOutcome).toHaveBeenCalledTimes(2);
    });

    expect(screen.queryByText('Could not refresh Drive and Bin. The result is still unknown.')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.',
      ),
    ).toBeInTheDocument();
    expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
    expect(deleteNodes).toHaveBeenCalledTimes(1);
  });

  it('selects files and folders and clears the selection', () => {
    renderCellsTable();

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(3);
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(checkboxes[1]).toHaveAccessibleName('Select Marketing images');

    fireEvent.click(checkboxes[1]);
    expect(screen.getByRole('button', {name: 'Move'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Move'})).toHaveStyle({pointerEvents: 'auto'});
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByRole('row', {name: /Marketing images/})).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', {name: 'Clear selection'})).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeChecked();

    fireEvent.click(screen.getByRole('button', {name: 'Clear selection'}));
    expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('checkbox').every(checkbox => {
        return !(checkbox as HTMLInputElement).checked;
      }),
    ).toBe(true);
  });

  it('keeps selection but hides Move in the recycle bin', () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    try {
      renderCellsTable({selectionScopeKey: 'conversation:/bin'});
      fireEvent.click(screen.getAllByRole('checkbox')[1]);

      expect(screen.getByText('1 selected')).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
      expect(screen.getByRole('button', {name: 'Delete permanently'})).toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('cancels permanent deletion without a request and confirms the captured mixed selection once', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Performed'}),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefresh});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));

      const confirmation = await screen.findByRole('dialog');
      expect(within(confirmation).getByRole('heading', {name: 'Delete permanently?'})).toBeInTheDocument();
      expect(within(confirmation).getByText(/2 selected items/)).toBeInTheDocument();
      expect(within(confirmation).getByText(/selected folder contents/)).toBeInTheDocument();

      await user.click(within(confirmation).getByRole('button', {name: 'Cancel'}));
      expect(repository.deleteNodes).not.toHaveBeenCalled();
      expect(screen.getByText('2 selected')).toBeInTheDocument();

      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      await waitFor(() => {
        expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      });
      expect(repository.deleteNodes).toHaveBeenCalledWith({uuids: ['folder-id', 'file-id'], permanently: true});
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('2 selected')).not.toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('does not retry a permanent delete when the result is unknown', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Background'}),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'blocks Bin selection and Restore during a permanent-delete request in %s',
    async themeId => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
      const user = userEvent.setup();
      let resolveDelete: (response: {Status: string}) => void = () => {
        return undefined;
      };
      const deleteRequest = new Promise<{Status: string}>(resolve => {
        resolveDelete = resolve;
      });
      const onRefresh = jest.fn();
      const repository = {
        deleteNodes: jest.fn().mockReturnValue(deleteRequest),
      } as unknown as CellsRepository;

      try {
        renderCellsTable({cellsRepository: repository, onRefresh, themeId});
        await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
        await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

        expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
        expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
        expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
        expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeDisabled();
        expect(screen.queryByRole('button', {name: 'Restore'})).not.toBeInTheDocument();
        expect(repository.deleteNodes).toHaveBeenCalledTimes(1);

        await act(async () => {
          resolveDelete({Status: 'Performed'});
          await deleteRequest;
        });

        expect(onRefresh).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeEnabled();
        expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
      } finally {
        window.location.hash = originalHash;
      }
    },
  );

  it('blocks Bin selection while a permanent-delete job is reconciling', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const pendingStatus = Promise.withResolvers<unknown>();
    const getBackgroundActionInfo = jest.fn().mockReturnValue(pendingStatus.promise);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      await waitFor(() => {
        expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      });
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
      expect(screen.queryByRole('button', {name: 'Restore'})).not.toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      await act(async () => {
        pendingStatus.resolve({Status: 'Finished'});
        await pendingStatus.promise;
      });
    } finally {
      pendingStatus.resolve({Status: 'Finished'});
      window.location.hash = originalHash;
    }
  });

  it('reports a permanent delete completed after leaving the Bin table', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const request = Promise.withResolvers<Awaited<ReturnType<CellsRepository['deleteNodes']>>>();
    const repository = {deleteNodes: jest.fn().mockReturnValue(request.promise)} as unknown as CellsRepository;

    try {
      const table = renderCellsTable({cellsRepository: repository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      table.hideTable();

      await act(async () => {
        request.resolve({Status: RestActionStatus.Performed});
        await request.promise;
      });

      expect(screen.getByText('cells.bulkDelete.status.deleted')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('continues a permanent delete job after leaving the Bin table', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: RestActionStatus.Background,
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo,
    } as unknown as CellsRepository;

    try {
      const table = renderCellsTable({cellsRepository: repository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      await waitFor(() => {
        expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      });
      table.hideTable();

      await waitFor(() => {
        expect(screen.getByText('cells.bulkDelete.status.deleted')).toBeInTheDocument();
      });
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('reconnects permanent delete review after returning to the Bin', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const request = Promise.withResolvers<Awaited<ReturnType<CellsRepository['deleteNodes']>>>();
    const repository = {deleteNodes: jest.fn().mockReturnValue(request.promise)} as unknown as CellsRepository;
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);

    try {
      const table = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      table.hideTable();

      await act(async () => {
        request.reject(new Error('delete outcome unknown'));
        await request.promise.catch(() => {
          return undefined;
        });
      });
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();

      table.showTable();
      const refreshButton = await screen.findByRole('button', {name: 'Refresh Bin'});
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
      await user.click(refreshButton);
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      table.rerenderWithNodes([]);
      await waitFor(() => {
        expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeInTheDocument();
      });
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('unlocks Bin selection after refreshing a confirmed failed delete on return', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const request = Promise.withResolvers<Awaited<ReturnType<CellsRepository['deleteNodes']>>>();
    const repository = {deleteNodes: jest.fn().mockReturnValue(request.promise)} as unknown as CellsRepository;
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);

    try {
      const table = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      table.hideTable();

      await act(async () => {
        request.reject(new BackendError('Delete rejected', undefined, StatusCode.FORBIDDEN));
        await request.promise.catch(() => {
          return undefined;
        });
      });
      table.showTable();

      await user.click(await screen.findByRole('button', {name: 'Refresh Bin'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeEnabled();
      });
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'shows an authoritative delete rejection without treating it as pending work in %s',
    async themeId => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
      const user = userEvent.setup();
      const rejectedError = new BackendError('Delete rejected', undefined, StatusCode.FORBIDDEN);
      const onRefreshAndReportSuccess = jest.fn();
      const repository = {
        deleteNodes: jest.fn().mockRejectedValue(rejectedError),
      } as unknown as CellsRepository;

      try {
        renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, themeId});
        await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
        await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'The delete request was rejected. Resolve the issue before trying again.',
        );
        expect(screen.queryByText('cells.bulkDelete.status.deleting')).not.toBeInTheDocument();
        expect(screen.getByText('1 selected')).toBeInTheDocument();
        expect(screen.getByRole('button', {name: 'Delete permanently'})).toBeEnabled();
        expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
        expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();
      } finally {
        window.location.hash = originalHash;
      }
    },
  );

  it('keeps a request-timeout response unresolved because the delete outcome is uncertain', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest
        .fn()
        .mockRejectedValue(new BackendError('Request timed out', undefined, StatusCode.REQUEST_TIMEOUT)),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('does not report completion while a delete background job is unfinished', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job', Status: 'Running'}],
      }),
      getBackgroundActionInfo: jest.fn().mockResolvedValue({Name: 'delete', JobUuid: 'delete-job', Status: 'Running'}),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByText('1 selected')).toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it.each([
    {description: 'a missing status', firstRead: Promise.resolve({})},
    {description: 'an unknown status', firstRead: Promise.resolve({Status: JobsTaskStatus.Unknown})},
    {description: 'a rejected status read', firstRead: undefined},
  ])('refreshes and retries after $description without repeating the delete', async ({firstRead}) => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo: jest
        .fn()
        .mockImplementationOnce(() => {
          return firstRead ?? Promise.reject(new Error('status unavailable'));
        })
        .mockResolvedValue({Status: JobsTaskStatus.Finished}),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      await act(async () => {
        clock.advanceByMilliseconds(1000);
      });
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
      });
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(2);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(screen.getByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      view.unmount();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('shows an unresolved warning after a rejected request without retrying it', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockRejectedValue(new Error('request failed')),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('does not delete if the Bin folder changes while confirmation is open without a rerender', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin/folder-a';
    const user = userEvent.setup();
    const repository = {
      deleteNodes: jest.fn(),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({
        cellsRepository: repository,
        selectionScopeKey: 'conversation-id:recycle_bin/folder-a:bin',
      });
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));

      const confirmation = await screen.findByRole('dialog');
      window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin/folder-b';
      await user.click(within(confirmation).getByRole('button', {name: 'Delete'}));

      expect(repository.deleteNodes).not.toHaveBeenCalled();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('checks the Bin automatically and clears the lock after every selected root disappears', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    let resolveFirstRefresh: (wasSuccessful: boolean) => void = () => {
      return undefined;
    };
    let rerenderWithNodes: (nodes: CellNode[]) => void = () => {
      return undefined;
    };
    let rerenderAfterSuccessfulRefresh = (): void => {
      return undefined;
    };
    const onRefreshAndReportSuccess = jest
      .fn()
      .mockImplementationOnce(() => {
        return new Promise<boolean>(resolve => {
          resolveFirstRefresh = resolve;
        });
      })
      .mockImplementationOnce(async () => {
        rerenderAfterSuccessfulRefresh();
        return true;
      });
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo: jest
        .fn()
        .mockResolvedValueOnce({Name: 'delete', JobUuid: 'delete-job', Status: JobsTaskStatus.Running})
        .mockResolvedValueOnce({Name: 'delete', JobUuid: 'delete-job', Status: JobsTaskStatus.Finished}),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      rerenderWithNodes = view.rerenderWithNodes;
      rerenderAfterSuccessfulRefresh = () => {
        return rerenderWithNodes([]);
      };
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);

      await act(async () => {
        clock.advanceByMilliseconds(10_000);
        await Promise.resolve();
      });
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);

      await act(async () => {
        rerenderWithNodes([view.file]);
        resolveFirstRefresh(true);
        await Promise.resolve();
      });
      expect(screen.getByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(screen.getByText('1 selected')).toBeInTheDocument();
      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
        });
      });

      await waitFor(() => {
        expect(screen.queryByText('cells.bulkDelete.status.deleting')).not.toBeInTheDocument();
      });
      expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(2);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('keeps checking while selected roots remain, then offers a bounded read-only recovery', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Background'}),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });

      for (
        let attempt = 0;
        attempt < 20 && screen.queryByRole('button', {name: 'Refresh Bin'}) === null;
        attempt += 1
      ) {
        await act(async () => {
          clock.advanceByMilliseconds(1000);
          await Promise.resolve();
        });
      }

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Deletion is taking longer than expected. Refresh the Bin to check before taking further action.',
      );
      expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
      expect(screen.getByText('1 selected')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);

      const refreshCount = onRefreshAndReportSuccess.mock.calls.length;
      await act(async () => {
        clock.advanceByMilliseconds(100_000);
        await Promise.resolve();
      });
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(refreshCount);

      await user.click(screen.getByRole('button', {name: 'Refresh Bin'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(refreshCount + 1);
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Selected items still appear in the Bin. The action remains blocked until they disappear.',
      );
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('offers an in-place read-only retry after a bounded, hung Bin check', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const refreshResolvers: Array<(wasSuccessful: boolean) => void> = [];
    const pendingRefreshes: Promise<boolean>[] = [];
    const createPendingRefresh = (): Promise<boolean> => {
      const refresh = new Promise<boolean>(resolve => {
        refreshResolvers.push(resolve);
      });
      pendingRefreshes.push(refresh);
      return refresh;
    };
    let view: ReturnType<typeof renderCellsTable> | undefined;
    const onRefreshAndReportSuccess = jest
      .fn()
      .mockImplementationOnce(createPendingRefresh)
      .mockImplementationOnce(createPendingRefresh)
      .mockImplementationOnce(async () => {
        if (view === undefined) {
          throw new Error('The table must be rendered before the recovery refresh.');
        }
        view.rerenderWithNodes([view.folder]);
        return true;
      });
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Background'}),
    } as unknown as CellsRepository;

    try {
      view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      await act(async () => {
        clock.advanceByMilliseconds(20_000);
        await Promise.resolve();
      });

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Deletion is taking longer than expected. Refresh the Bin to check before taking further action.',
      );
      expect(screen.getByRole('button', {name: 'Refresh Bin'})).toBeEnabled();
      await user.click(screen.getByRole('button', {name: 'Refresh Bin'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
      });
      await act(async () => {
        clock.advanceByMilliseconds(20_000);
        await Promise.resolve();
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Deletion is taking longer than expected. Refresh the Bin to check before taking further action.',
      );
      expect(screen.getByRole('button', {name: 'Refresh Bin'})).toBeEnabled();

      await user.click(screen.getByRole('button', {name: 'Refresh Bin'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(3);
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Selected items still appear in the Bin. The action remains blocked until they disappear.',
      );
      expect(screen.getByText('1 selected')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);

      await act(async () => {
        refreshResolvers[0](true);
        refreshResolvers[1](true);
        await Promise.all(pendingRefreshes);
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Selected items still appear in the Bin. The action remains blocked until they disappear.',
      );
      expect(screen.getByRole('button', {name: 'Refresh Bin'})).toBeEnabled();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      view?.unmount();
      window.location.hash = originalHash;
    }
  });

  it('keeps the action locked when automatic Bin reads fail or reject', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('refresh failed'))
      .mockResolvedValue(false);
    const repository = {
      deleteNodes: jest.fn().mockRejectedValue(new Error('request outcome unknown')),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });

      for (
        let attempt = 0;
        attempt < 20 && screen.queryByRole('button', {name: 'Refresh Bin'}) === null;
        attempt += 1
      ) {
        await act(async () => {
          clock.advanceByMilliseconds(1000);
          await Promise.resolve();
        });
      }

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not refresh the Bin. The delete outcome is still unknown.',
      );
      expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
      expect(screen.getByRole('button', {name: 'Refresh Bin'})).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('reports failed Bin reads while reconciling a failed delete job', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('refresh failed'))
      .mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo: jest.fn().mockResolvedValue({
        Name: 'delete',
        JobUuid: 'delete-job',
        Status: JobsTaskStatus.Error,
      }),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
        });
      });
      expect(screen.getByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();

      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(3);
        });
      });
      expect(screen.getByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      view.unmount();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('keeps reconciling partial results after a delete job fails', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo: jest.fn().mockResolvedValue({
        Name: 'delete',
        JobUuid: 'delete-job',
        Status: JobsTaskStatus.Error,
        StatusMessage: 'Storage rejected deletion',
      }),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      onRefreshAndReportSuccess
        .mockImplementationOnce(async () => {
          return true;
        })
        .mockImplementationOnce(async () => {
          view.rerenderWithNodes([view.file]);
          return true;
        })
        .mockImplementationOnce(async () => {
          view.rerenderWithNodes([]);
          return true;
        });
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(1);

      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
        });
      });
      expect(screen.getByText('1 selected')).toBeInTheDocument();
      expect(screen.getByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();

      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(3);
        });
      });
      await waitFor(() => {
        expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
      });
      expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('preserves a failed job outcome when another job status is unknown', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [
          {Name: 'delete', JobUuid: 'failed-job'},
          {Name: 'delete', JobUuid: 'unknown-job'},
        ],
      }),
      getBackgroundActionInfo: jest.fn().mockImplementation(({jobUuid}: {jobUuid: string}) => {
        return Promise.resolve({Status: jobUuid === 'failed-job' ? JobsTaskStatus.Error : JobsTaskStatus.Unknown});
      }),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));

      expect(await screen.findByText('cells.bulkDelete.status.deleting')).toBeInTheDocument();
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      view.unmount();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it.each(['scope change', 'unmount'])('does not refresh after %s cancels a pending job read', async cancellation => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    let resolveStatus: (response: {Status: typeof JobsTaskStatus.Finished}) => void = () => {
      return undefined;
    };
    const pendingStatus = new Promise<{Status: typeof JobsTaskStatus.Finished}>(resolve => {
      resolveStatus = resolve;
    });
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'delete', JobUuid: 'delete-job'}],
      }),
      getBackgroundActionInfo: jest.fn().mockReturnValue(pendingStatus),
    } as unknown as CellsRepository;

    try {
      const view = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      await waitFor(() => {
        expect(repository.getBackgroundActionInfo).toHaveBeenCalledTimes(1);
      });

      if (cancellation === 'scope change') {
        view.rerenderWithSelectionScope('another-bin-folder');
      } else {
        view.unmount();
      }
      await act(async () => {
        resolveStatus({Status: JobsTaskStatus.Finished});
        clock.advanceByMilliseconds(20_000);
      });

      expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('stops scheduled Bin checks when selection scope changes', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Background'}),
    } as unknown as CellsRepository;

    try {
      const {rerenderWithSelectionScope} = renderCellsTable({
        cellsRepository: repository,
        onRefreshAndReportSuccess,
        clock,
      });
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });

      rerenderWithSelectionScope('another-bin-folder');
      await act(async () => {
        clock.advanceByMilliseconds(10_000);
        await Promise.resolve();
      });

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('cells.bulkDelete.status.deleting')).not.toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('stops scheduled Bin checks when the table unmounts', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = {
      deleteNodes: jest.fn().mockResolvedValue({Status: 'Background'}),
    } as unknown as CellsRepository;

    try {
      const {unmount} = renderCellsTable({cellsRepository: repository, onRefreshAndReportSuccess, clock});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Delete'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });

      unmount();
      await act(async () => {
        clock.advanceByMilliseconds(10_000);
        await Promise.resolve();
      });

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(repository.deleteNodes).toHaveBeenCalledTimes(1);
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('does not delete if the view leaves the recycle bin while confirmation is open', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const repository = {
      deleteNodes: jest.fn(),
    } as unknown as CellsRepository;

    try {
      renderCellsTable({cellsRepository: repository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));

      const confirmation = await screen.findByRole('dialog');
      window.location.hash = '#/conversation/conversation-id@example.com/files';
      await user.click(within(confirmation).getByRole('button', {name: 'Delete'}));

      expect(repository.deleteNodes).not.toHaveBeenCalled();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('rechecks node permission when confirmation is open', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    const user = userEvent.setup();
    const repository = {
      deleteNodes: jest.fn(),
    } as unknown as CellsRepository;

    try {
      const {file, folder, rerenderWithNodes} = renderCellsTable({cellsRepository: repository});
      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Delete permanently'}));

      const confirmation = await screen.findByRole('dialog');
      rerenderWithNodes([{...folder, selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER}, file]);
      await user.click(within(confirmation).getByRole('button', {name: 'Delete'}));

      expect(repository.deleteNodes).not.toHaveBeenCalled();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('hides permanent deletion when any selected item is viewer-only', () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/recycle_bin';
    try {
      const viewerFile = createNode({
        id: 'viewer-file',
        name: 'Viewer file',
        type: CellNodeType.FILE,
        selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
      });
      renderCellsTable({initialNodes: [createNode({id: 'editor-folder', name: 'Editor folder'}), viewerFile]});
      fireEvent.click(screen.getByRole('checkbox', {name: 'Select Editor folder'}));
      fireEvent.click(screen.getByRole('checkbox', {name: 'Select Viewer file'}));

      expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('browses destinations without listing selected items, moving, or clearing selection', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const repository = {
      getAllNodes: jest
        .fn()
        .mockResolvedValueOnce({
          Nodes: [
            {Type: 'COLLECTION', Uuid: 'source-folder', Path: 'wire-cells-web/Marketing images'},
            {Type: 'COLLECTION', Uuid: 'design-reviews', Path: 'wire-cells-web/Design reviews'},
            {Type: 'COLLECTION', Uuid: 'legal', Path: 'wire-cells-web/Legal'},
          ],
        })
        .mockResolvedValueOnce({
          Nodes: [
            {Type: 'COLLECTION', Uuid: 'quarterly-reviews', Path: 'wire-cells-web/Design reviews/Quarterly reviews'},
          ],
        })
        .mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn(),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, folderPath: 'wire-cells-web/Marketing images'});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));

    const preview = await screen.findByRole('dialog');
    expect(within(preview).getByRole('heading', {name: 'Move to folder'})).toBeInTheDocument();
    expect(
      within(preview).queryByText('Choose a destination in this conversation’s Drive, then move the selected items.'),
    ).not.toBeInTheDocument();
    expect(within(preview).queryByText(/Current destination:/)).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', {name: 'cells.breadcrumb.files'})).toBeInTheDocument();
    expect(within(preview).queryByRole('region', {name: 'Selected items'})).not.toBeInTheDocument();
    expect(within(preview).queryByText('Wire logs.pdf')).not.toBeInTheDocument();
    expect(within(preview).getByRole('button', {name: 'Move'})).toBeEnabled();

    const selectedSourceFolder = await within(preview).findByRole('button', {name: 'Marketing images Selected'});
    expect(selectedSourceFolder).toBeDisabled();
    await user.click(await within(preview).findByRole('button', {name: 'Design reviews'}));
    expect(within(preview).getByRole('button', {name: 'Design reviews'})).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(preview).getByRole('button', {name: 'Open Design reviews'}));
    const designReviewsBreadcrumbs = within(preview).getAllByRole('list')[0];
    expect(within(designReviewsBreadcrumbs).getByText('Design reviews')).toBeInTheDocument();
    await user.click(await within(preview).findByRole('button', {name: 'Open Quarterly reviews'}));
    const quarterlyReviewsBreadcrumbs = within(preview).getAllByRole('list')[0];
    expect(within(quarterlyReviewsBreadcrumbs).getByText('Quarterly reviews')).toBeInTheDocument();
    await waitFor(() => {
      expect(repository.getAllNodes).toHaveBeenCalledTimes(3);
    });
    expect(repository.moveNodes).not.toHaveBeenCalled();

    await user.click(within(preview).getByRole('button', {name: 'cells.moveNodeModal.cancelButton'}));

    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(
      screen.getAllByRole('checkbox').every(checkbox => {
        return (checkbox as HTMLInputElement).checked;
      }),
    ).toBe(true);

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const reopenedPreview = await screen.findByRole('dialog');
    expect(within(reopenedPreview).getByRole('heading', {name: 'Move to folder'})).toBeInTheDocument();
    expect(within(reopenedPreview).getByRole('button', {name: 'cells.breadcrumb.files'})).toBeInTheDocument();
    expect(within(reopenedPreview).queryByRole('region', {name: 'Selected items'})).not.toBeInTheDocument();
    expect(within(reopenedPreview).queryByText('Wire logs.pdf')).not.toBeInTheDocument();
    await user.click(within(reopenedPreview).getByRole('button', {name: 'cells.moveNodeModal.cancelButton'}));

    expect(repository.moveNodes).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('creates a folder, refreshes the picker, and moves only after selecting it', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest
        .fn()
        .mockResolvedValueOnce({Nodes: []})
        .mockResolvedValueOnce({
          Nodes: [{Type: 'COLLECTION', Uuid: 'reports', Path: 'conversation-id@example.com/Reports'}],
        }),
      createFolder: jest.fn().mockResolvedValue(undefined),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        AffectedNodes: [{Path: 'conversation-id@example.com/Reports/Wire logs.pdf', Uuid: 'file-id'}],
      }),
    } as unknown as CellsRepository;
    const selectedFile = createNode({
      id: 'file-id',
      name: 'Wire logs.pdf',
      path: 'conversation-id@example.com/Wire logs.pdf',
      type: CellNodeType.FILE,
      extension: 'pdf',
    });
    renderCellsTable({cellsRepository: repository, initialNodes: [selectedFile], onRefresh});

    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.moveNodeModal.createFolder.hintButton'}));
    expect(within(dialog).getByRole('heading', {name: 'Create Folder'})).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('cells.newItemMenuModal.labelFolder'), 'Reports');
    await user.click(within(dialog).getByRole('button', {name: 'cells.newItemMenuModal.primaryAction'}));

    await waitFor(() => {
      expect(repository.createFolder).toHaveBeenCalledWith({
        path: 'conversation-id@example.com',
        name: 'Reports',
      });
    });
    const reportsFolder = await within(dialog).findByRole('button', {name: 'Reports'});
    expect(reportsFolder).toHaveAttribute('aria-pressed', 'false');
    expect(repository.moveNodes).not.toHaveBeenCalled();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await user.click(reportsFolder);
    expect(reportsFolder).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledWith({
        currentPaths: ['conversation-id@example.com/Wire logs.pdf'],
        targetPath: 'conversation-id@example.com/Reports',
      });
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('warns when only some affected nodes are reported without naming failed items', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const breadcrumbAnchor = document.createElement('div');
    document.body.appendChild(breadcrumbAnchor);
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        BackgroundActions: [{Name: 'move', JobUuid: 'move-job', Status: 'Finished'}],
        AffectedNodes: [{Path: 'Drive/Moved.pdf', Uuid: 'moved'}],
      }),
    } as unknown as CellsRepository;
    const selectedFiles = [
      createNode({
        id: 'moved',
        name: 'Moved.pdf',
        path: 'conversation-id@example.com/Drive/Moved.pdf',
        type: CellNodeType.FILE,
      }),
      createNode({
        id: 'not-reported',
        name: 'Not reported.pdf',
        path: 'conversation-id@example.com/Drive/Not reported.pdf',
        type: CellNodeType.FILE,
      }),
    ];
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: selectedFiles,
      onRefresh,
      selectionBarAnchor: breadcrumbAnchor,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Moved.pdf'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Not reported.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const warningCopy =
      'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.';
    expect(screen.getByRole('alert')).toHaveTextContent(warningCopy);
    const tableRegion = screen.getByRole('table').parentElement;
    expect(tableRegion).not.toBeNull();
    expect(within(tableRegion as HTMLElement).getByText(warningCopy)).toBeInTheDocument();
    expect(within(tableRegion as HTMLElement).queryByRole('status')).not.toBeInTheDocument();
    expect(within(breadcrumbAnchor).queryByText(warningCopy)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Moved.pdf');
    expect(screen.getByRole('alert')).not.toHaveTextContent('Not reported.pdf');
    expect(screen.queryByText('Moved 2 items')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
    breadcrumbAnchor.remove();
    window.location.hash = originalHash;
  });

  it('keeps unresolved selections locked after a failed refresh and clears them after a successful refresh', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
    const user = userEvent.setup();
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        AffectedNodes: [{Path: 'Drive/Moved.pdf', Uuid: 'moved'}],
      }),
    } as unknown as CellsRepository;
    const selectedFiles = [
      createNode({
        id: 'moved',
        name: 'Moved.pdf',
        path: 'conversation-id@example.com/Drive/Moved.pdf',
        type: CellNodeType.FILE,
      }),
      createNode({
        id: 'not-reported',
        name: 'Not reported.pdf',
        path: 'conversation-id@example.com/Drive/Not reported.pdf',
        type: CellNodeType.FILE,
      }),
    ];
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: selectedFiles,
      onRefreshAndReportSuccess,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Moved.pdf'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Not reported.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'})).toBeEnabled();
    expect(screen.queryByRole('checkbox', {name: 'Select Moved.pdf'})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select Not reported.pdf'})).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));

    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    const tableRegion = screen.getByRole('table').parentElement;
    expect(tableRegion).not.toBeNull();
    expect(within(tableRegion as HTMLElement).getByText(/The move may be incomplete/)).toBeInTheDocument();
    expect(within(tableRegion as HTMLElement).getByRole('alert')).toHaveTextContent(
      'cells.newItemMenuModalForm.genericError',
    );
    expect(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'})).toBeEnabled();
    expect(screen.queryByRole('checkbox', {name: 'Select Moved.pdf'})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select Not reported.pdf'})).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));

    expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Moved.pdf'})).not.toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Not reported.pdf'})).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', {name: 'Select Moved.pdf'}));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it.each([
    {description: 'no job evidence', backgroundActions: undefined},
    {description: 'an empty job list', backgroundActions: []},
    {
      description: 'an unrelated finished job',
      backgroundActions: [{Name: 'copy', JobUuid: 'copy-job', Status: 'Finished'}],
    },
    {description: 'a finished job without an ID', backgroundActions: [{Name: 'move', JobUuid: '', Status: 'Finished'}]},
    {description: 'a job without status', backgroundActions: [{Name: 'move', JobUuid: 'move-job'}]},
    {description: 'a running job', backgroundActions: [{Name: 'move', JobUuid: 'move-job', Status: 'Running'}]},
    {description: 'an unknown job', backgroundActions: [{Name: 'move', JobUuid: 'move-job', Status: 'Unknown'}]},
    {
      description: 'mixed finished and failed jobs',
      backgroundActions: [
        {Name: 'move', JobUuid: 'finished-job', Status: 'Finished'},
        {Name: 'move', JobUuid: 'failed-job', Status: 'Error'},
      ],
    },
  ])(
    'requires review and a successful refresh when Performed has $description but no node evidence',
    async ({backgroundActions}) => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
      const user = userEvent.setup();
      const onRefresh = jest.fn();
      const onRefreshAndReportSuccess = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      const repository = {
        getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
        moveNodes: jest.fn().mockResolvedValue({Status: 'Performed', BackgroundActions: backgroundActions}),
      } as unknown as CellsRepository;
      renderCellsTable({
        cellsRepository: repository,
        initialNodes: [
          createNode({
            id: 'unknown-file',
            path: 'conversation-id@example.com/Drive/Node name',
            type: CellNodeType.FILE,
          }),
        ],
        onRefresh,
        onRefreshAndReportSuccess,
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select Node name'}));
      await user.click(screen.getByRole('button', {name: 'Move'}));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
      await user.click(within(dialog).getByRole('button', {name: 'Move'}));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The move job finished, but item locations are unknown. Refresh Drive to check before trying again.',
      );
      expect(screen.queryByText('Moved 1 items')).not.toBeInTheDocument();
      expect(screen.queryByRole('progressbar', {name: 'Move completed'})).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
      expect(onRefresh).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(screen.getByText('cells.newItemMenuModalForm.genericError')).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', {name: 'Select Node name'})).not.toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));

      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', {name: 'Select Node name'})).not.toBeChecked();
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
      expect(onRefresh).not.toHaveBeenCalled();
      window.location.hash = originalHash;
    },
  );

  it.each([
    {
      description: 'a polled background job',
      response: {Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]},
      statusChecks: 1,
    },
    {
      description: 'an awaited job',
      response: {Status: 'Performed', BackgroundActions: [{JobUuid: 'move-job', Name: 'move', Status: 'Finished'}]},
      statusChecks: 0,
    },
    {
      description: 'multiple awaited jobs',
      response: {
        Status: 'Performed',
        BackgroundActions: [
          {JobUuid: 'move-job-1', Name: 'move', Status: 'Finished'},
          {JobUuid: 'move-job-2', Name: 'move', Status: 'Finished'},
        ],
      },
      statusChecks: 0,
    },
  ])('completes and refreshes with $description and no item outcomes', async ({response, statusChecks}) => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue(response),
      getBackgroundMoveInfo: jest.fn().mockResolvedValue({Status: 'Finished', JobUuid: 'move-job', Name: 'move'}),
    } as unknown as CellsRepository;
    const table = renderCellsTable({
      cellsRepository: repository,
      initialNodes: [
        createNode({id: 'unknown-file', path: 'conversation-id@example.com/Drive/Node name', type: CellNodeType.FILE}),
      ],
      onRefresh,
    });
    onRefresh.mockImplementation(() => {
      table.rerenderWithNodes([]);
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Node name'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'Move completed'})).toHaveAttribute('aria-valuenow', '100');
    expect(screen.queryByRole('button', {name: 'cells.bulkMove.refreshDrive'})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', {name: 'Select Node name'})).not.toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(statusChecks);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('keeps the folder form open with an error when creation fails', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files';
    const user = userEvent.setup();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      createFolder: jest.fn().mockRejectedValue(new Error('folder creation failed')),
      moveNodes: jest.fn(),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, initialNodes: [createNode({type: CellNodeType.FILE})]});

    await user.click(screen.getByRole('checkbox', {name: 'Select Node name'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.moveNodeModal.createFolder.hintButton'}));
    await user.type(within(dialog).getByLabelText('cells.newItemMenuModal.labelFolder'), 'Reports');
    await user.click(within(dialog).getByRole('button', {name: 'cells.newItemMenuModal.primaryAction'}));

    expect(await within(dialog).findByText('cells.newItemMenuModalForm.genericError')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('cells.newItemMenuModal.labelFolder')).toHaveValue('Reports');
    expect(repository.moveNodes).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('returns to the destination picker when folder creation is canceled', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files';
    const user = userEvent.setup();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      createFolder: jest.fn(),
      moveNodes: jest.fn(),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, initialNodes: [createNode({type: CellNodeType.FILE})]});

    await user.click(screen.getByRole('checkbox', {name: 'Select Node name'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.moveNodeModal.createFolder.hintButton'}));
    await user.click(within(dialog).getByRole('button', {name: 'cells.newItemMenuModal.secondaryAction'}));

    expect(within(dialog).getByRole('heading', {name: 'Move to folder'})).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', {name: 'cells.moveNodeModal.createFolder.hintButton'}),
    ).toBeInTheDocument();
    expect(repository.createFolder).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('moves to the drive root from a nested route, refreshes after Performed, and closes the preview', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web/Marketing images';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        AffectedNodes: [
          {Uuid: 'folder-id', Path: 'conversation-id@example.com/Images'},
          {Uuid: 'file-id', Path: 'conversation-id@example.com/Wire logs.pdf'},
        ],
      }),
    } as unknown as CellsRepository;
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: [
        createNode({id: 'folder-id', name: 'Marketing images', path: 'wire-cells-web/Marketing images/Images'}),
        createNode({
          id: 'file-id',
          name: 'Wire logs.pdf',
          path: 'wire-cells-web/Marketing images/Wire logs.pdf',
          type: CellNodeType.FILE,
          extension: 'pdf',
        }),
      ],
      onRefresh,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    const submitButton = within(dialog).getByRole('button', {name: 'Move'});
    await waitFor(() => {
      expect(submitButton).toBeEnabled();
    });
    await user.click(submitButton);

    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    });
    expect(repository.moveNodes).toHaveBeenCalledWith({
      currentPaths: ['wire-cells-web/Marketing images/Images', 'wire-cells-web/Marketing images/Wire logs.pdf'],
      targetPath: 'conversation-id@example.com',
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    window.location.hash = originalHash;
  });

  it('keeps background progress visible and prevents another move across navigation and action toggles', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const backgroundResponse = {Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]};
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue(backgroundResponse),
      getBackgroundMoveInfo: jest.fn().mockResolvedValue({Status: 'Running'}),
    } as unknown as CellsRepository;
    const {rerenderWithSelectionScope} = renderCellsTable({
      cellsRepository: repository,
      folderPath: 'wire-cells-web/Marketing images',
      onRefresh,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();

    rerenderWithSelectionScope('conversation:/subfolder');
    rerenderWithSelectionScope('conversation:/files');
    rerenderWithSelectionScope('conversation:/files', false);
    rerenderWithSelectionScope('conversation:/files', true);
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('moves a selected file to the folder shown by the active breadcrumb', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web/folder';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        AffectedNodes: [{Uuid: 'nested-file', Path: 'conversation-id@example.com/wire-cells-web/folder/aaaa-1.docx'}],
      }),
    } as unknown as CellsRepository;
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: [
        createNode({
          id: 'nested-file',
          name: 'aaaa-1.docx',
          path: 'wire-cells-web/other-folder/aaaa-1.docx',
          type: CellNodeType.FILE,
          extension: 'docx',
        }),
      ],
      onRefresh,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select aaaa-1.docx'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const preview = await screen.findByRole('dialog');
    const breadcrumbs = within(preview).getAllByRole('list')[0];
    expect(within(breadcrumbs).getByText('folder')).toBeInTheDocument();
    expect(within(preview).getByRole('button', {name: 'Move'})).toBeEnabled();
    await user.click(within(preview).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledWith({
        currentPaths: ['wire-cells-web/other-folder/aaaa-1.docx'],
        targetPath: 'conversation-id@example.com/wire-cells-web/folder',
      });
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('allows moving a file to its immediate parent but blocks its current parent', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web/A/B';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest
        .fn()
        .mockResolvedValueOnce({Nodes: []})
        .mockResolvedValueOnce({
          Nodes: [{Type: 'COLLECTION', Uuid: 'folder-b', Path: 'wire-cells-web/A/B'}],
        }),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Performed',
        AffectedNodes: [{Uuid: 'report-file', Path: 'conversation-id@example.com/wire-cells-web/A/Report.pdf'}],
      }),
    } as unknown as CellsRepository;
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: [
        createNode({
          id: 'report-file',
          name: 'Report.pdf',
          path: 'wire-cells-web/A/B/Report.pdf',
          type: CellNodeType.FILE,
          extension: 'pdf',
        }),
      ],
      onRefresh,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Report.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const preview = await screen.findByRole('dialog');
    expect(within(preview).getByRole('button', {name: 'Move'})).toBeDisabled();
    await user.click(within(preview).getByRole('button', {name: 'A'}));

    const breadcrumbs = within(preview).getAllByRole('list')[0];
    expect(within(breadcrumbs).getByText('A')).toBeInTheDocument();
    expect(await within(preview).findByRole('button', {name: 'B Current location'})).toBeDisabled();
    expect(within(preview).getByRole('button', {name: 'Move'})).toBeEnabled();

    await user.click(within(preview).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledWith({
        currentPaths: ['wire-cells-web/A/B/Report.pdf'],
        targetPath: 'conversation-id@example.com/wire-cells-web/A',
      });
    });
    window.location.hash = originalHash;
  });

  it('refreshes and completes only after every background job finishes', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web/Marketing images';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const backgroundResponse = {
      Status: 'Background',
      AffectedNodes: [{Path: 'wire-cells-web/Marketing images', Uuid: 'folder-id'}],
      BackgroundActions: [
        {JobUuid: 'move-job-1', Name: 'move'},
        {JobUuid: 'move-job-2', Name: 'move'},
      ],
    };
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue(backgroundResponse),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Finished'})
        .mockResolvedValueOnce({Status: 'Running'})
        .mockResolvedValueOnce({Status: 'Finished'})
        .mockResolvedValueOnce({Status: 'Finished'}),
    } as unknown as CellsRepository;
    renderCellsTable({
      cellsRepository: repository,
      folderPath: 'wire-cells-web/Marketing images/Reports',
      onRefresh,
      clock,
    });
    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
    });
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(4);
      });
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'Move completed'})).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByRole('button', {name: 'Move'})).toBeEnabled();
    expect(screen.queryByRole('button', {name: 'cells.bulkMove.refreshDrive'})).not.toBeInTheDocument();
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(4);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await Promise.resolve();
    });

    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(4);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('warns when one background job finishes while another fails', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [
          {JobUuid: 'finished-job', Name: 'move'},
          {JobUuid: 'failed-job', Name: 'move'},
        ],
      }),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Finished'})
        .mockResolvedValueOnce({Status: 'Error'}),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, folderPath: 'wire-cells-web/Marketing images', onRefresh});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.',
    );
    expect(
      screen.getAllByRole('alert').map(alert => {
        return alert.textContent;
      }),
    ).toContain(
      'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.',
    );
    expect(screen.queryByText('Moved 1 items')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar', {name: 'Move completed'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
    expect(onRefresh).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it.each([true, false])(
    'requires a user refresh after a status lookup failure followed by terminal error (refresh succeeds: %s)',
    async refreshSucceeded => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
      const user = userEvent.setup();
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const onRefresh = jest.fn();
      const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(refreshSucceeded);
      const repository = {
        getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
        moveNodes: jest
          .fn()
          .mockResolvedValueOnce({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]})
          .mockResolvedValueOnce({Status: 'Performed'}),
        getBackgroundMoveInfo: jest
          .fn()
          .mockRejectedValueOnce(new Error('Status unavailable'))
          .mockResolvedValueOnce({Status: 'Error'}),
      } as unknown as CellsRepository;
      renderCellsTable({cellsRepository: repository, onRefresh, onRefreshAndReportSuccess, clock});

      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Move'}));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', {name: 'Move'}));
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
      });
      expect(onRefresh).not.toHaveBeenCalled();

      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
      expect(onRefresh).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.',
      );
      expect(
        screen.getAllByRole('alert').map(alert => {
          return alert.textContent;
        }),
      ).toContain(
        'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.',
      );
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));
      await waitFor(() => {
        expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      });
      expect(onRefresh).not.toHaveBeenCalled();
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
      if (refreshSucceeded) {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();
      } else {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        const tableRegion = screen.getByRole('table').parentElement;
        expect(tableRegion).not.toBeNull();
        expect(
          within(tableRegion as HTMLElement).getByText(
            'The move jobs failed or were interrupted. Refresh Drive to check item locations before trying again.',
          ),
        ).toBeInTheDocument();
        expect(within(tableRegion as HTMLElement).getByRole('alert')).toHaveTextContent(
          'cells.newItemMenuModalForm.genericError',
        );
      }
      window.location.hash = originalHash;
    },
  );

  it('jitters unknown-status retries within bounded, increasing exponential intervals', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const randomSamples = [0, 1 - Number.EPSILON];
    let randomSampleIndex = 0;
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]}),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'}),
    } as unknown as CellsRepository;
    const random = (): number => {
      return randomSamples[randomSampleIndex++] ?? 0.5;
    };
    renderCellsTable({cellsRepository: repository, clock, random});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      clock.advanceByMilliseconds(749);
      await Promise.resolve();
    });
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    await act(async () => {
      clock.advanceByMilliseconds(1);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
    });

    await act(async () => {
      clock.advanceByMilliseconds(2499);
      await Promise.resolve();
    });
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
    await act(async () => {
      clock.advanceByMilliseconds(1);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(3);
      });
    });
  });

  it('keeps normal polling steady and resets the retry backoff after a known status', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const random = jest.fn(() => {
      return 0.5;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]}),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Running'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Finished'}),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, clock, random});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });
    expect(random).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
    });
    expect(random).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(3);
      });
    });
    expect(random).toHaveBeenCalledTimes(2);

    await act(async () => {
      clock.advanceByMilliseconds(999);
      await Promise.resolve();
    });
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(3);
    await act(async () => {
      clock.advanceByMilliseconds(1);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(4);
      });
    });
  });

  it('keeps retry blocked after a mixed terminal result despite loading or refreshed rows', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const movedFile = createNode({
      id: 'moved-file',
      name: 'Moved.pdf',
      path: 'wire-cells-web/Moved.pdf',
      type: CellNodeType.FILE,
    });
    const failedFile = createNode({
      id: 'failed-file',
      name: 'Failed.pdf',
      path: 'wire-cells-web/Failed.pdf',
      type: CellNodeType.FILE,
    });
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValueOnce({
          Status: 'Background',
          BackgroundActions: [
            {JobUuid: 'moved-job', Name: 'move'},
            {JobUuid: 'failed-job', Name: 'move'},
          ],
        })
        .mockResolvedValueOnce({Status: 'Performed'}),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Finished'})
        .mockResolvedValueOnce({Status: 'Error'}),
    } as unknown as CellsRepository;
    const table = renderCellsTable({
      cellsRepository: repository,
      initialNodes: [movedFile, failedFile],
      onRefresh,
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Moved.pdf'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Failed.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
    });
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The move may be incomplete. Check item locations before trying again. Move stays disabled in this view.',
    );
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();

    table.rerenderWithNodes([movedFile, failedFile]);
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    table.rerenderWithNodes([]);
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    table.rerenderWithNodes([movedFile, failedFile]);
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    table.rerenderWithNodes([failedFile]);
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('bounds status lookup retries and offers a safe status check recovery', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefresh = jest.fn();
    const random = jest.fn(() => {
      return 0.5;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        AffectedNodes: [{Path: 'conversation-id@example.com/Marketing images', Uuid: 'folder-id'}],
        BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}],
      }),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Unknown'})
        .mockResolvedValueOnce({Status: 'Finished'}),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, onRefresh, clock, random});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    for (const [attempt, delay] of [1000, 2000, 4000, 8000, 16000].entries()) {
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(attempt + 1);
      });
      await act(async () => {
        clock.advanceByMilliseconds(delay);
        await Promise.resolve();
      });
    }
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(6);
    });
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(random).toHaveBeenCalledTimes(5);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The move status could not be checked. Refresh Drive to check item locations before trying again.',
    );
    expect(
      screen.getAllByRole('alert').map(alert => {
        return alert.textContent;
      }),
    ).toContain('The move status could not be checked. Refresh Drive to check item locations before trying again.');
    await user.click(screen.getByRole('button', {name: 'cells.bulkMove.checkStatus'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(7);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    window.location.hash = originalHash;
  });

  it('keeps the destination dialog open while tracking a background move', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]}),
      getBackgroundMoveInfo: jest
        .fn()
        .mockResolvedValueOnce({Status: 'Running'})
        .mockResolvedValueOnce({Status: 'Finished'}),
    } as unknown as CellsRepository;
    const {rerenderWithSelectionScope} = renderCellsTable({cellsRepository: repository, onRefresh, clock});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', {name: 'Processing'})).toBeDisabled();
    expect(within(dialog).getByRole('button', {name: 'Processing'})).toHaveTextContent('Processing');
    expect(within(dialog).getByRole('button', {name: 'cells.modal.closeButton'})).toBeDisabled();
    expect(within(dialog).queryByRole('button', {name: 'cells.moveNodeModal.cancelButton'})).not.toBeInTheDocument();

    rerenderWithSelectionScope('conversation:/files/subfolder');
    rerenderWithSelectionScope('conversation:/files');
    rerenderWithSelectionScope('conversation:/files', false);
    rerenderWithSelectionScope('conversation:/files', true);
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    window.location.hash = originalHash;
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'finishes a background move after the Files table unmounts in %s',
    async themeId => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
      const user = userEvent.setup();
      const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
      const onRefresh = jest.fn();
      const repository = {
        getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
        moveNodes: jest.fn().mockResolvedValue({
          Status: 'Background',
          BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}],
        }),
        getBackgroundMoveInfo: jest
          .fn()
          .mockResolvedValueOnce({Status: 'Running'})
          .mockResolvedValueOnce({Status: 'Finished'}),
      } as unknown as CellsRepository;
      const table = renderCellsTable({cellsRepository: repository, onRefresh, clock, themeId});

      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('button', {name: 'Move'}));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', {name: 'Move'}));
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
      });

      table.hideTable();
      expect(screen.getByText('Moving 1 items')).toBeInTheDocument();
      await act(async () => {
        clock.advanceByMilliseconds(1000);
        await waitFor(() => {
          expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
        });
      });

      expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
      expect(onRefresh).not.toHaveBeenCalled();
      table.showTable();
      expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
      window.location.hash = originalHash;
    },
  );

  it('starts background observation when the move request settles after leaving Files', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const moveRequest = Promise.withResolvers<Awaited<ReturnType<CellsRepository['moveNodes']>>>();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockReturnValue(moveRequest.promise),
      getBackgroundMoveInfo: jest.fn().mockResolvedValue({Status: 'Finished'}),
    } as unknown as CellsRepository;
    const table = renderCellsTable({cellsRepository: repository, clock});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();

    table.hideTable();
    await act(async () => {
      moveRequest.resolve({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]});
      await moveRequest.promise;
    });

    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Moved 1 items')).toBeInTheDocument();
    window.location.hash = originalHash;
  });

  it.each([
    ['missing status', {}],
    ['missing job identifiers', {Status: 'Background'}],
  ])('keeps recovery guidance open for a malformed Background response with %s', async (_scenario, response) => {
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockResolvedValue(response),
      getBackgroundMoveInfo: jest.fn(),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, onRefresh});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));

    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The move status could not be checked. Refresh Drive to check item locations before trying again.',
    );
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(repository.getBackgroundMoveInfo).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeInTheDocument();
  });

  it('ignores an in-flight status response after the table unmounts', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    let resolveStatus: (response: {Status: string}) => void = noop;
    const pendingStatus = new Promise<{Status: string}>(resolve => {
      resolveStatus = resolve;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]}),
      getBackgroundMoveInfo: jest.fn().mockReturnValue(pendingStatus),
    } as unknown as CellsRepository;
    const {unmount} = renderCellsTable({cellsRepository: repository, onRefresh});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });

    unmount();
    await act(async () => {
      resolveStatus({Status: 'Finished'});
      await pendingStatus;
    });
    expect(onRefresh).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('clears background status timers when the table unmounts', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest
        .fn()
        .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]}),
      getBackgroundMoveInfo: jest.fn().mockResolvedValue({Status: 'Running'}),
    } as unknown as CellsRepository;
    const {unmount} = renderCellsTable({cellsRepository: repository, clock});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });

    unmount();
    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await Promise.resolve();
    });
    expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('prevents duplicate submissions while a move request is pending', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    let resolveMove: (response: object) => void = noop;
    const pendingMove = new Promise<object>(resolve => {
      resolveMove = resolve;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockReturnValue(pendingMove),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, folderPath: 'wire-cells-web/Marketing images'});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    const submitButton = within(dialog).getByRole('button', {name: 'Move'});
    await waitFor(() => {
      expect(submitButton).toBeEnabled();
    });

    await user.click(submitButton);
    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 2 items')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
    expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeDisabled();
    fireEvent.click(screen.getByRole('row', {name: /Wire logs\.pdf/}), {metaKey: true});
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', {name: 'Processing'})).toBeDisabled();
    expect(within(dialog).getByRole('button', {name: 'Processing'})).toHaveTextContent('Processing');
    expect(within(dialog).getByRole('button', {name: 'cells.modal.closeButton'})).toBeDisabled();
    expect(within(dialog).queryByRole('button', {name: 'cells.moveNodeModal.cancelButton'})).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'Processing'})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Move'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Move to bin'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Download'})).toBeDisabled();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveMove({
        Status: 'Performed',
        AffectedNodes: [
          {Uuid: 'folder-id', Path: 'conversation-id@example.com/wire-cells-web/Marketing images'},
          {Uuid: 'file-id', Path: 'conversation-id@example.com/wire-cells-web/Wire logs.pdf'},
        ],
      });
    });
    await waitFor(() => {
      expect(screen.getByText('Moved 2 items')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', {name: 'Move completed'})).toHaveAttribute('aria-valuenow', '100');
    window.location.hash = originalHash;
  });

  it('keeps a dismissed provisional popup hidden after the request starts background polling', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    let resolveMove: (response: object) => void = noop;
    const pendingMove = new Promise<object>(resolve => {
      resolveMove = resolve;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockReturnValue(pendingMove),
      getBackgroundMoveInfo: jest.fn().mockResolvedValue({Status: 'Running'}),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, clock, folderPath: 'wire-cells-web/Marketing images'});

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Move to folder')).toBeInTheDocument();
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();

    await user.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();
    await act(async () => {
      resolveMove({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]});
    });
    await waitFor(() => {
      expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(repository.getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
    });
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();
    expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    window.location.hash = originalHash;
  });

  it('disables submission for a folder and its selected child without sending a request', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
    const user = userEvent.setup();
    const folder = createNode({id: 'folder', name: 'Folder', path: 'Drive/Folder', type: CellNodeType.FOLDER});
    const child = createNode({
      id: 'child',
      name: 'Child file',
      path: 'Drive/Folder/child.txt',
      type: CellNodeType.FILE,
      extension: 'txt',
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn(),
    } as unknown as CellsRepository;
    renderCellsTable({cellsRepository: repository, initialNodes: [folder, child]});

    await user.click(screen.getByRole('checkbox', {name: 'Select Folder'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select Child file'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', {name: 'Move'})).toBeDisabled();
    expect(repository.moveNodes).not.toHaveBeenCalled();
    window.location.hash = originalHash;
  });

  it('hides bulk Move when any selected node is not movable', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/Drive';
    try {
      const user = userEvent.setup();
      const folder = createNode({id: 'folder', name: 'Folder', path: 'Drive/Folder'});
      const viewerFile = createNode({
        id: 'viewer-file',
        name: 'Viewer file',
        path: 'Drive/viewer.txt',
        type: CellNodeType.FILE,
        selfUserDriveRole: 'viewer',
      });
      const repository = {
        getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
        moveNodes: jest.fn(),
      } as unknown as CellsRepository;
      renderCellsTable({cellsRepository: repository, initialNodes: [folder, viewerFile]});

      await user.click(screen.getByRole('checkbox', {name: 'Select Folder'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Viewer file'}));

      expect(screen.getByText('2 selected')).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
      expect(repository.moveNodes).not.toHaveBeenCalled();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'keeps one failure announcement and recovery available in %s',
    async themeId => {
      const originalHash = window.location.hash;
      window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
      const user = userEvent.setup();
      const onRefresh = jest.fn();
      let rejectMove: (reason: unknown) => void = noop;
      const pendingMove = new Promise<object>((_, reject) => {
        rejectMove = reject;
      });
      const repository = {
        getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
        moveNodes: jest.fn().mockReturnValue(pendingMove),
      } as unknown as CellsRepository;
      renderCellsTable({
        cellsRepository: repository,
        folderPath: 'wire-cells-web/Marketing images',
        onRefresh,
        themeId,
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
      await user.click(screen.getByRole('button', {name: 'Move'}));

      const dialog = await screen.findByRole('dialog');
      const submitButton = within(dialog).getByRole('button', {name: 'Move'});
      await waitFor(() => {
        expect(submitButton).toBeEnabled();
      });
      await user.click(submitButton);

      await waitFor(() => {
        expect(repository.moveNodes).toHaveBeenCalledTimes(1);
      });
      expect(screen.getByText('Move to folder')).toBeInTheDocument();
      expect(screen.getByText('Moving 2 items')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
      expect(within(dialog).getByRole('button', {name: 'Processing'})).toBeDisabled();
      expect(within(dialog).getByRole('button', {name: 'Processing'})).toHaveTextContent('Processing');
      expect(within(dialog).getByRole('button', {name: 'cells.modal.closeButton'})).toBeDisabled();
      await act(async () => {
        rejectMove(new Error('Move failed'));
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('Moving 2 items')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The move request failed. Some items may have moved. Refresh Drive to check item locations before trying again.',
      );
      const tableRegion = screen.getByRole('table').parentElement;
      expect(tableRegion).not.toBeNull();
      expect(
        within(tableRegion as HTMLElement).getByText(
          'The move request failed. Some items may have moved. Refresh Drive to check item locations before trying again.',
        ),
      ).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(within(tableRegion as HTMLElement).queryByRole('status')).not.toBeInTheDocument();
      expect(onRefresh).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', {name: 'fileCardDefaultCloseButtonLabel'}));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      const bannerRegion = screen.getByRole('table').parentElement;
      expect(bannerRegion).not.toBeNull();
      expect(
        within(bannerRegion as HTMLElement).getByText(
          'The move request failed. Some items may have moved. Refresh Drive to check item locations before trying again.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));
      expect(
        screen.queryByText(
          'The move request failed. Some items may have moved. Refresh Drive to check item locations before trying again.',
        ),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
      window.location.hash = originalHash;
    },
  );
});

describe('CellsTable selection keyboard access', () => {
  it('toggles a named checkbox with the keyboard', async () => {
    const user = userEvent.setup();
    renderCellsTable();
    const checkbox = screen.getByRole('checkbox', {name: 'Select Marketing images'});

    checkbox.focus();
    await user.keyboard(' ');

    expect(checkbox).toBeChecked();
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    const checkboxAfterSelection = screen.getByRole('checkbox', {name: 'Select Marketing images'});
    checkboxAfterSelection.focus();
    await user.keyboard(' ');

    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();
    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
  });
});

describe('CellsTable selection interactions', () => {
  it('preserves selection when opening a file from row options', async () => {
    const user = userEvent.setup();
    renderCellsTable();
    const checkbox = screen.getByRole('checkbox', {name: 'Select Marketing images'});
    fireEvent.click(checkbox);
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', {name: 'cells.options.label'})[1]);
    await user.click(screen.getByRole('menuitem', {name: 'cells.options.open'}));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(checkbox).toBeChecked();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });
});

describe('CellsTable selection scope', () => {
  it('resets pending move state when the folder scope changes and ignores the old response', async () => {
    const originalHash = window.location.hash;
    window.location.hash = '#/conversation/conversation-id@example.com/files/wire-cells-web';
    const user = userEvent.setup();
    let resolveMove: (response: object) => void = noop;
    const pendingMove = new Promise<object>(resolve => {
      resolveMove = resolve;
    });
    const repository = {
      getAllNodes: jest.fn().mockResolvedValue({Nodes: []}),
      moveNodes: jest.fn().mockReturnValue(pendingMove),
    } as unknown as CellsRepository;
    const {rerenderWithSelectionScope} = renderCellsTable({
      cellsRepository: repository,
      folderPath: 'wire-cells-web/Marketing images',
      resetStatusOnScopeChange: true,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    await user.click(screen.getByRole('button', {name: 'Move'}));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', {name: 'cells.breadcrumb.files'}));
    await user.click(within(dialog).getByRole('button', {name: 'Move'}));
    await waitFor(() => {
      expect(repository.moveNodes).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Moving 1 items')).toBeInTheDocument();

    rerenderWithSelectionScope('conversation:/files/subfolder');
    expect(screen.queryByText('Moving 1 items')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    expect(screen.getByRole('button', {name: 'Move'})).toBeInTheDocument();

    await act(async () => {
      resolveMove({
        Status: 'Performed',
        AffectedNodes: [{Uuid: 'folder-id', Path: 'conversation-id@example.com/wire-cells-web/Marketing images'}],
      });
    });
    expect(screen.getByRole('button', {name: 'Move'})).toBeInTheDocument();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    window.location.hash = originalHash;
  });

  it('clears selected nodes when the folder/view scope changes', () => {
    const {rerenderWithSelectionScope} = renderCellsTable();
    const checkbox = screen.getByRole('checkbox', {name: 'Select Marketing images'});
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    rerenderWithSelectionScope('conversation:/files/subfolder');

    expect(screen.queryByRole('button', {name: 'cells.selection.clear'})).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).not.toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    rerenderWithSelectionScope('conversation:/bin');

    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')[0]).not.toBeChecked();
  });

  it('removes selected items and count when a refresh removes nodes', () => {
    const {file, rerenderWithNodes} = renderCellsTable();
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Marketing images'}));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    rerenderWithNodes([file]);

    expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).not.toBeChecked();
  });

  it('hides selection controls when selection is out of scope', () => {
    renderCellsTable({selectionEnabled: false});

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

const createInternalDragTransfer = (): DataTransfer => {
  const types: string[] = [];
  return {
    types,
    dropEffect: 'none',
    effectAllowed: 'none',
    setData: (type: string) => {
      types.push(type);
    },
  } as unknown as DataTransfer;
};

describe('CellsTable row modifier selection', () => {
  it('selects files and folders with Command-click without opening them, then drags the selection', () => {
    const originalHash = window.location.hash;
    const {file} = renderCellsTable();
    fireEvent.click(screen.getByRole('button', {name: file.name, hidden: true}), {metaKey: true});
    fireEvent.click(screen.getByRole('button', {name: 'Marketing images', hidden: true}), {metaKey: true});

    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: `Select ${file.name}`})).toBeChecked();
    expect(screen.getByRole('checkbox', {name: 'Select Marketing images'})).toBeChecked();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.hash).toBe(originalHash);
    expect(screen.getByRole('row', {name: /Wire logs\.pdf/})).toHaveAttribute('draggable', 'true');

    fireEvent.click(screen.getByRole('button', {name: file.name, hidden: true}), {metaKey: true});
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', {name: `Select ${file.name}`})).not.toBeChecked();
  });

  it('selects from the row and keeps the checkbox and menu interactions working', () => {
    renderCellsTable();
    const fileRow = screen.getByRole('row', {name: /Wire logs\.pdf/});

    fireEvent.click(fileRow);
    expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();
    fireEvent.click(fileRow, {metaKey: true});
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}), {metaKey: true});
    expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();
    fireEvent.click(within(fileRow).getByRole('button', {name: 'cells.options.label'}), {metaKey: true});
    expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();
  });

  it('keeps ordinary folder clicks for navigation and supports Control-click selection', () => {
    const originalHash = window.location.hash;
    try {
      renderCellsTable();
      fireEvent.click(screen.getByRole('button', {name: 'Marketing images', hidden: true}));
      expect(window.location.hash).toContain('files/Marketing/images');
      expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', {name: 'Wire logs.pdf', hidden: true}), {ctrlKey: true});
      expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeChecked();
    } finally {
      window.location.hash = originalHash;
    }
  });

  it('does not select a row when selection is out of scope', () => {
    renderCellsTable({selectionEnabled: false});
    fireEvent.click(screen.getByRole('button', {name: 'Wire logs.pdf', hidden: true}), {metaKey: true});
    expect(screen.queryByRole('button', {name: 'Clear selection'})).not.toBeInTheDocument();
  });
});
describe('CellsTable internal drag and drop', () => {
  it('keeps bulk actions visible and disabled during a drag-and-drop move', async () => {
    let resolveMove: (response: object) => void = noop;
    const moveNodes = jest.fn().mockImplementation(() => {
      return new Promise(resolve => {
        resolveMove = resolve;
      });
    });
    const downloadSelectionArchive = jest.fn();
    renderCellsTable({cellsRepository: {moveNodes, downloadSelectionArchive} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const source = screen.getByRole('row', {name: /Wire logs\.pdf/});
    const target = screen.getByRole('row', {name: /Marketing images/});
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(source, {dataTransfer: transfer});
    fireEvent.drop(target, {dataTransfer: transfer});
    await waitFor(() => {
      expect(moveNodes).toHaveBeenCalledTimes(1);
    });
    for (const name of ['Download', 'Move', 'Move to bin']) {
      const button = screen.getByRole('button', {name});
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(source).toHaveAttribute('draggable', 'false');
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
    expect(downloadSelectionArchive).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(moveNodes).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveMove({Status: 'Performed', AffectedNodes: [{Uuid: 'file-id'}]});
    });
  });

  it('offers refresh after a background drop fails in an unmounted Files table', async () => {
    let resolveStatus: (status: object) => void = noop;
    const pendingStatus = new Promise<object>(resolve => {
      resolveStatus = resolve;
    });
    const moveNodes = jest
      .fn()
      .mockResolvedValue({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]});
    const getBackgroundMoveInfo = jest.fn().mockReturnValue(pendingStatus);
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const {hideTable, showTable} = renderCellsTable({
      cellsRepository: {moveNodes, getBackgroundMoveInfo} as unknown as CellsRepository,
      onRefreshAndReportSuccess,
    });
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    fireEvent.drop(screen.getByRole('row', {name: /Marketing images/}), {dataTransfer: transfer});
    await waitFor(() => {
      expect(getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });

    hideTable();
    showTable();
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const source = screen.getByRole('row', {name: /Wire logs\.pdf/});
    expect(source).toHaveAttribute('draggable', 'false');
    await act(async () => {
      resolveStatus({Status: JobsTaskStatus.Error});
    });
    expect(await screen.findByRole('button', {name: 'cells.bulkMove.refreshDrive'})).toBeInTheDocument();
    expect(moveNodes).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', {name: 'cells.bulkMove.refreshDrive'}));
    await waitFor(() => {
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', {name: 'cells.bulkMove.refreshDrive'})).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    expect(source).toHaveAttribute('draggable', 'true');
  });

  it('blocks another drop after the Files table remounts until the background move finishes', async () => {
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const moveNodes = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Background', BackgroundActions: [{JobUuid: 'move-job', Name: 'move'}]})
      .mockResolvedValueOnce({Status: 'Performed', AffectedNodes: [{Uuid: 'file-id'}]});
    const getBackgroundMoveInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const {hideTable, showTable} = renderCellsTable({
      cellsRepository: {moveNodes, getBackgroundMoveInfo} as unknown as CellsRepository,
      clock,
    });
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const source = screen.getByRole('row', {name: /Wire logs\.pdf/});
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(source, {dataTransfer: transfer});
    fireEvent.drop(screen.getByRole('row', {name: /Marketing images/}), {dataTransfer: transfer});
    await waitFor(() => {
      expect(getBackgroundMoveInfo).toHaveBeenCalledTimes(1);
    });

    hideTable();
    showTable();
    const remountedSource = screen.getByRole('row', {name: /Wire logs\.pdf/});
    const remountedTarget = screen.getByRole('row', {name: /Marketing images/});
    expect(remountedSource).toHaveAttribute('draggable', 'false');
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeDisabled();
    expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeDisabled();
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    const secondTransfer = createInternalDragTransfer();
    fireEvent.dragStart(remountedSource, {dataTransfer: secondTransfer});
    fireEvent.drop(remountedTarget, {dataTransfer: secondTransfer});
    expect(moveNodes).toHaveBeenCalledTimes(1);

    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(getBackgroundMoveInfo).toHaveBeenCalledTimes(2);
      });
    });
    expect(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'})).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    expect(remountedSource).toHaveAttribute('draggable', 'true');
    const thirdTransfer = createInternalDragTransfer();
    fireEvent.dragStart(remountedSource, {dataTransfer: thirdTransfer});
    fireEvent.drop(remountedTarget, {dataTransfer: thirdTransfer});
    await waitFor(() => {
      expect(moveNodes).toHaveBeenCalledTimes(2);
    });
  });

  it('moves every selected item into a folder without opening the Move dialog or uploading files', async () => {
    const moveNodes = jest
      .fn()
      .mockResolvedValue({Status: 'Performed', AffectedNodes: [{Uuid: 'file-id'}, {Uuid: 'other-id'}]});
    const onRefresh = jest.fn();
    const otherFolder = createNode({id: 'other-id', name: 'Other folder', path: 'conversation-id@example.com/Other'});
    const folder = createNode({id: 'target-id', name: 'Target', path: 'conversation-id@example.com/Target'});
    const file = createNode({
      id: 'file-id',
      name: 'Wire logs.pdf',
      path: 'conversation-id@example.com/Wire logs.pdf',
      type: CellNodeType.FILE,
    });
    const {onDropFilesToFolder} = renderCellsTable({
      initialNodes: [folder, file, otherFolder],
      cellsRepository: {moveNodes} as unknown as CellsRepository,
      onRefresh,
    });
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Other folder'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    const target = screen.getByRole('row', {name: /Target/});
    fireEvent.dragOver(target, {dataTransfer: transfer});
    expect(target).toHaveAttribute('data-folder-drop-active', 'true');
    expect(transfer.dropEffect).toBe('move');
    fireEvent.drop(target, {dataTransfer: transfer});

    await waitFor(() => {
      return expect(moveNodes).toHaveBeenCalledWith({
        currentPaths: ['conversation-id@example.com/Wire logs.pdf', 'conversation-id@example.com/Other'],
        targetPath: 'conversation-id@example.com/Target',
      });
    });
    expect(moveNodes).toHaveBeenCalledTimes(1);
    expect(onDropFilesToFolder).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', {name: 'Move to folder'})).not.toBeInTheDocument();
  });

  it.each([
    {destination: 'itself', targetAccessibleName: /Source/},
    {destination: 'a descendant', targetAccessibleName: /Child/},
  ])('does not move a selected folder into $destination', ({targetAccessibleName}) => {
    const moveNodes = jest.fn();
    const folder = createNode({id: 'source-id', name: 'Source', path: 'conversation-id@example.com/Source'});
    const child = createNode({id: 'child-id', name: 'Child', path: 'conversation-id@example.com/Source/Child'});
    renderCellsTable({initialNodes: [folder, child], cellsRepository: {moveNodes} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Source'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Source/}), {dataTransfer: transfer});
    const target = screen.getByRole('row', {name: targetAccessibleName});
    fireEvent.dragOver(target, {dataTransfer: transfer});
    fireEvent.drop(target, {dataTransfer: transfer});

    expect(target).not.toHaveAttribute('data-folder-drop-active');
    expect(moveNodes).not.toHaveBeenCalled();
  });

  it('does not move a file into its current folder', () => {
    const moveNodes = jest.fn();
    const file = createNode({
      id: 'file-id',
      name: 'Wire logs.pdf',
      path: 'conversation-id@example.com/Marketing/images/Wire logs.pdf',
      type: CellNodeType.FILE,
    });
    const folder = createNode({
      id: 'folder-id',
      name: 'Marketing images',
      path: 'conversation-id@example.com/Marketing/images',
    });
    renderCellsTable({initialNodes: [folder, file], cellsRepository: {moveNodes} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    const target = screen.getByRole('row', {name: /Marketing images/});
    fireEvent.dragOver(target, {dataTransfer: transfer});
    fireEvent.drop(target, {dataTransfer: transfer});

    expect(target).not.toHaveAttribute('data-folder-drop-active');
    expect(moveNodes).not.toHaveBeenCalled();
  });

  it('reports an unresolved outcome when the move request fails', async () => {
    const moveNodes = jest.fn().mockRejectedValue(new Error('network unavailable'));
    renderCellsTable({cellsRepository: {moveNodes} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    fireEvent.drop(screen.getByRole('row', {name: /Marketing images/}), {dataTransfer: transfer});

    await waitFor(() => {
      return expect(screen.getByRole('alert')).toHaveTextContent('The move request failed');
    });
    expect(screen.queryByRole('button', {name: 'Move'})).not.toBeInTheDocument();
    expect(moveNodes).toHaveBeenCalledTimes(1);
  });

  it('does not start a second move while the first request is pending', async () => {
    const moveCompletion = Promise.withResolvers<unknown>();
    const moveNodes = jest.fn().mockReturnValue(moveCompletion.promise);
    renderCellsTable({cellsRepository: {moveNodes} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    const target = screen.getByRole('row', {name: /Marketing images/});
    fireEvent.drop(target, {dataTransfer: transfer});
    fireEvent.drop(target, {dataTransfer: transfer});

    expect(moveNodes).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('row', {name: /Wire logs\.pdf/})).toHaveAttribute('draggable', 'false');
    await act(async () => {
      moveCompletion.resolve(undefined);
      await moveCompletion.promise;
    });
  });

  it('does not allow dragging without Move permission', () => {
    const moveNodes = jest.fn();
    renderCellsTable({
      cellsRepository: {moveNodes} as unknown as CellsRepository,
      selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
    });
    expect(screen.queryByRole('checkbox', {name: 'Select Wire logs.pdf'})).not.toBeInTheDocument();
    const source = screen.getByRole('row', {name: /Wire logs\.pdf/});
    expect(source).toHaveAttribute('draggable', 'false');
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(source, {dataTransfer: transfer});
    fireEvent.drop(screen.getByRole('row', {name: /Marketing images/}), {dataTransfer: transfer});
    expect(moveNodes).not.toHaveBeenCalled();
  });

  it('rejects a drag after the selection scope changes', () => {
    const moveNodes = jest.fn();
    const {rerenderWithSelectionScope} = renderCellsTable({cellsRepository: {moveNodes} as unknown as CellsRepository});
    fireEvent.click(screen.getByRole('checkbox', {name: 'Select Wire logs.pdf'}));
    const transfer = createInternalDragTransfer();
    fireEvent.dragStart(screen.getByRole('row', {name: /Wire logs\.pdf/}), {dataTransfer: transfer});
    rerenderWithSelectionScope('another-folder');
    fireEvent.drop(screen.getByRole('row', {name: /Marketing images/}), {dataTransfer: transfer});
    expect(moveNodes).not.toHaveBeenCalled();
  });
});

describe('CellsTable folder row drop target', () => {
  it('highlights a folder row and drops files into that folder path', async () => {
    const droppedFile = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const dataTransfer = createDataTransfer([droppedFile]);
    const {onDropFilesToFolder, onFolderDropTargetChange} = renderCellsTable();
    const folderRow = screen.getByRole('row', {name: /Marketing images/});

    fireEvent.dragEnter(folderRow, {dataTransfer});

    expect(folderRow).toHaveAttribute('data-folder-drop-active', 'true');
    expect(onFolderDropTargetChange).toHaveBeenLastCalledWith('Marketing images');
    expect(screen.getByRole('status')).toHaveTextContent('sharedDriveDropOverlayTitle');
    expect(screen.getByRole('status')).toHaveTextContent('Marketing images');
    expect(screen.getByRole('status').querySelector('[title="Marketing images"]')).toBeInTheDocument();

    fireEvent.drop(folderRow, {dataTransfer});

    await waitFor(() => {
      return expect(onDropFilesToFolder).toHaveBeenCalledWith(
        [droppedFile],
        'conversation-id@example.com/Marketing/images',
      );
    });
    expect(onFolderDropTargetChange).toHaveBeenLastCalledWith(null);
  });

  it('preserves folder row paths exactly', async () => {
    const droppedFile = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const dataTransfer = createDataTransfer([droppedFile]);
    const {onDropFilesToFolder} = renderCellsTable({folderPath: 'direct-upload'});
    const folderRow = screen.getByRole('row', {name: /Marketing images/});

    fireEvent.drop(folderRow, {dataTransfer});

    await waitFor(() => {
      return expect(onDropFilesToFolder).toHaveBeenCalledWith([droppedFile], 'direct-upload');
    });
  });

  it('reports folder discovery failure without uploading partial files to the folder row', async () => {
    const {onDropFilesToFolder, onDropReadError} = renderCellsTable();
    const folderRow = screen.getByRole('row', {name: /Marketing images/});
    const failedDirectory = {
      isDirectory: true,
      isFile: false,
      name: 'Reports',
      fullPath: '/Reports',
      createReader: () => {
        return {
          readEntries: (_success: unknown, failure: (error: DOMException) => void) => {
            return failure(new DOMException('Directory unavailable', 'NotFoundError'));
          },
        };
      },
    };
    const dataTransfer = {
      dropEffect: 'none',
      files: [],
      items: [
        {
          webkitGetAsEntry: () => {
            return failedDirectory;
          },
        },
      ],
      types: ['Files'],
    };

    fireEvent.drop(folderRow, {dataTransfer});

    await waitFor(() => {
      return expect(onDropReadError).toHaveBeenCalledTimes(1);
    });
    expect(onDropFilesToFolder).not.toHaveBeenCalled();
  });

  it('does not make file rows folder drop targets', () => {
    const droppedFile = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const dataTransfer = createDataTransfer([droppedFile]);
    const {onDropFilesToFolder, onFolderDropTargetChange} = renderCellsTable();
    const fileRow = screen.getByRole('row', {name: /Wire logs\.pdf/});

    fireEvent.dragEnter(fileRow, {dataTransfer});
    fireEvent.drop(fileRow, {dataTransfer});

    expect(fileRow).not.toHaveAttribute('data-folder-drop-active');
    expect(onDropFilesToFolder).not.toHaveBeenCalled();
    expect(onFolderDropTargetChange).not.toHaveBeenCalled();
  });

  it('clears the folder drop target when the shared drop state is reset', () => {
    const droppedFile = new File(['content'], 'document.pdf', {type: 'application/pdf'});
    const dataTransfer = createDataTransfer([droppedFile]);
    const {rerenderWithResetKey} = renderCellsTable({folderDropResetKey: 0});
    const folderRow = screen.getByRole('row', {name: /Marketing images/});

    fireEvent.dragEnter(folderRow, {dataTransfer});

    expect(folderRow).toHaveAttribute('data-folder-drop-active', 'true');

    rerenderWithResetKey(1);

    expect(folderRow).not.toHaveAttribute('data-folder-drop-active');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('CellsTable restoring selected Bin items', () => {
  const binHash = '#/conversation/conversation-id@example.com/files/recycle_bin';
  const createBinNode = (name: string, pathInBin = name): CellNode => {
    return createNode({
      id: `${pathInBin}-id`,
      name,
      path: `conversation-id/recycle_bin/${pathInBin}`,
      type: CellNodeType.FILE,
      extension: 'txt',
    });
  };
  const createRepository = (overrides: Partial<Record<keyof CellsRepository, jest.Mock>> = {}): CellsRepository => {
    return {
      restoreNodes: jest.fn().mockResolvedValue({Status: 'Performed'}),
      lookupNodeByPath: jest.fn().mockResolvedValue({Uuid: 'folder-uuid'}),
      ...overrides,
    } as unknown as CellsRepository;
  };
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
    window.location.hash = binHash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('restores the confirmed top-level selection in one request and refreshes the Bin', async () => {
    const user = userEvent.setup();
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const repository = createRepository();
    renderCellsTable({
      cellsRepository: repository,
      onRefreshAndReportSuccess,
      initialNodes: [createBinNode('a.txt'), createBinNode('b.txt')],
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select b.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    const confirmation = await screen.findByRole('dialog');
    expect(
      within(confirmation).getByText(
        'The 2 items will be restored and available again to everyone in this conversation.',
      ),
    ).toBeInTheDocument();
    await user.click(within(confirmation).getByRole('button', {name: 'Restore selected items'}));

    await waitFor(() => {
      expect(repository.restoreNodes).toHaveBeenCalledTimes(1);
    });
    expect(repository.restoreNodes).toHaveBeenCalledWith({uuids: ['a.txt-id', 'b.txt-id']});
    await waitFor(() => {
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByText('2 selected')).not.toBeInTheDocument();
    });
  });

  it('shows restore progress in the bottom status popup and then the completed state', async () => {
    const user = userEvent.setup();
    let resolveRestore: (response: {Status: string}) => void = () => {
      return undefined;
    };
    const repository = createRepository({
      restoreNodes: jest.fn().mockReturnValue(
        new Promise<{Status: string}>(resolve => {
          resolveRestore = resolve;
        }),
      ),
    });
    renderCellsTable({cellsRepository: repository, initialNodes: [createBinNode('a.txt'), createBinNode('b.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select b.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore selected items'}));

    expect(await screen.findByText('cells.bulkRestore.status.restoring')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', {name: 'Processing'})).toBeInTheDocument();

    await act(async () => {
      resolveRestore({Status: 'Performed'});
    });

    expect(await screen.findByText('cells.bulkRestore.status.restored')).toBeInTheDocument();
    expect(screen.getAllByText('cells.bulkRestore.status.completed').length).toBeGreaterThan(0);
  });

  it('completes a restore job after leaving the Bin table', async () => {
    const user = userEvent.setup();
    const clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    const getBackgroundActionInfo = jest
      .fn()
      .mockResolvedValueOnce({Status: 'Running'})
      .mockResolvedValueOnce({Status: 'Finished'});
    const repository = createRepository({
      restoreNodes: jest.fn().mockResolvedValue({
        Status: 'Background',
        BackgroundActions: [{Name: 'restore', JobUuid: 'restore-job'}],
      }),
      getBackgroundActionInfo,
    });
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const table = renderCellsTable({
      cellsRepository: repository,
      onRefreshAndReportSuccess,
      initialNodes: [createBinNode('a.txt')],
      clock,
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore'}));
    await waitFor(() => {
      expect(getBackgroundActionInfo).toHaveBeenCalledTimes(1);
    });
    table.hideTable();
    await act(async () => {
      clock.advanceByMilliseconds(1000);
      await waitFor(() => {
        expect(getBackgroundActionInfo).toHaveBeenCalledTimes(2);
      });
    });

    expect(screen.getByText('cells.bulkRestore.status.restored')).toBeInTheDocument();
    expect(onRefreshAndReportSuccess).not.toHaveBeenCalled();
  });

  it('reconnects restore review after returning to the Bin', async () => {
    const user = userEvent.setup();
    const request = Promise.withResolvers<Awaited<ReturnType<CellsRepository['restoreNodes']>>>();
    const repository = createRepository({restoreNodes: jest.fn().mockReturnValue(request.promise)});
    const onRefreshAndReportSuccess = jest.fn().mockResolvedValue(true);
    const table = renderCellsTable({
      cellsRepository: repository,
      onRefreshAndReportSuccess,
      initialNodes: [createBinNode('a.txt')],
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore'}));
    await waitFor(() => {
      expect(repository.restoreNodes).toHaveBeenCalledTimes(1);
    });
    table.hideTable();
    await act(async () => {
      request.reject(new Error('backend restore failure'));
      await request.promise.catch(() => {
        return undefined;
      });
    });

    expect(await screen.findByText('cells.bulkRestore.status.needsReview')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();

    table.showTable();
    const refreshButton = await screen.findByRole('button', {name: 'Refresh Bin'});
    expect(screen.queryByRole('checkbox', {name: 'Select a.txt'})).not.toBeInTheDocument();
    await user.click(refreshButton);

    await waitFor(() => {
      expect(onRefreshAndReportSuccess).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByText('cells.bulkRestore.status.needsReview')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('checkbox', {name: 'Select a.txt'})).toBeEnabled();
    expect(repository.restoreNodes).toHaveBeenCalledTimes(1);
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'blocks Bin selection and permanent Delete while Restore runs in %s mode',
    async themeId => {
      const user = userEvent.setup();
      let resolveRestore: (response: {Status: string}) => void = noop;
      const restoreNodes = jest.fn().mockReturnValue(
        new Promise<{Status: string}>(resolve => {
          resolveRestore = resolve;
        }),
      );
      const deleteNodes = jest.fn();
      const repository = createRepository({restoreNodes, deleteNodes});
      renderCellsTable({
        cellsRepository: repository,
        initialNodes: [createBinNode('a.txt'), createBinNode('b.txt'), createBinNode('c.txt')],
        themeId,
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select b.txt'}));
      await user.click(screen.getByRole('button', {name: 'Restore'}));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore selected items'}));

      expect(screen.getByRole('checkbox', {name: 'Select a.txt'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select b.txt'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select c.txt'})).toBeDisabled();
      expect(screen.getByRole('checkbox', {name: 'Select all items on this page'})).toBeDisabled();
      expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
      expect(deleteNodes).not.toHaveBeenCalled();

      await act(async () => {
        resolveRestore({Status: 'Performed'});
      });
      expect(screen.getByRole('checkbox', {name: 'Select c.txt'})).toBeEnabled();
      expect(screen.queryByText('2 selected')).not.toBeInTheDocument();
    },
  );

  it('shows a failed restore in the popup and clears it once the Bin refresh succeeds', async () => {
    const user = userEvent.setup();
    const repository = createRepository({restoreNodes: jest.fn().mockRejectedValue(new Error('network'))});
    renderCellsTable({
      cellsRepository: repository,
      onRefreshAndReportSuccess: jest.fn().mockResolvedValue(true),
      initialNodes: [createBinNode('a.txt')],
    });
    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore'}));

    expect(await screen.findByText('cells.bulkRestore.status.needsReview')).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Refresh Bin'}));

    await waitFor(() => {
      expect(screen.queryByText('cells.bulkRestore.status.needsReview')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', {name: 'Refresh Bin'})).not.toBeInTheDocument();
  });

  it('keeps the existing single-item dialog when exactly one top-level item is selected', async () => {
    const user = userEvent.setup();
    const repository = createRepository();
    renderCellsTable({cellsRepository: repository, initialNodes: [createBinNode('a.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    const confirmation = await screen.findByRole('dialog');

    expect(within(confirmation).getByRole('heading', {name: 'Restore file?'})).toBeInTheDocument();
    expect(within(confirmation).getByText('a.txt')).toBeInTheDocument();
    await user.click(within(confirmation).getByRole('button', {name: 'Restore'}));
    await waitFor(() => {
      expect(repository.restoreNodes).toHaveBeenCalledWith({uuids: ['a.txt-id']});
    });
  });

  it('keeps the existing nested dialog and restores the parent when one nested item is selected', async () => {
    const user = userEvent.setup();
    const repository = createRepository();
    renderCellsTable({cellsRepository: repository, initialNodes: [createBinNode('a.txt', 'Reports/a.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    const confirmation = await screen.findByRole('dialog');

    expect(within(confirmation).getByRole('heading', {name: 'Restore file'})).toBeInTheDocument();
    expect(within(confirmation).getByText('Reports')).toBeInTheDocument();
    await user.click(within(confirmation).getByRole('button', {name: 'Restore Parent Folder'}));
    await waitFor(() => {
      expect(repository.restoreNodes).toHaveBeenCalledWith({uuids: ['folder-uuid']});
    });
  });

  it.each([
    {description: 'a top-level file', path: 'a.txt'},
    {description: 'a file inside a deleted folder', path: 'Reports/a.txt'},
  ])('closes the single-item restore dialog when navigating away from $description', async ({path}) => {
    const user = userEvent.setup();
    const repository = createRepository();
    const view = renderCellsTable({cellsRepository: repository, initialNodes: [createBinNode('a.txt', path)]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    view.rerenderWithSelectionScope('conversation:/other-folder');

    await waitFor(() => {
      return expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(repository.restoreNodes).not.toHaveBeenCalled();
  });

  it('explains that a deleted parent is restored and restores a shared parent only once', async () => {
    const user = userEvent.setup();
    const repository = createRepository();
    renderCellsTable({
      cellsRepository: repository,
      initialNodes: [createBinNode('a.txt', 'Reports/a.txt'), createBinNode('b.txt', 'Reports/2024/b.txt')],
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select b.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    const confirmation = await screen.findByRole('dialog');
    expect(
      within(confirmation).getByText(/The folder Reports with all its files will be restored\./),
    ).toBeInTheDocument();
    expect(within(confirmation).getByText(/The 2 items will be restored and available again/)).toBeInTheDocument();
    await user.click(within(confirmation).getByRole('button', {name: 'Restore selected items'}));

    await waitFor(() => {
      expect(repository.restoreNodes).toHaveBeenCalledTimes(1);
    });
    expect(repository.lookupNodeByPath).toHaveBeenCalledTimes(1);
    expect(repository.restoreNodes).toHaveBeenCalledWith({uuids: ['folder-uuid']});
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'summarizes a mixed restore alongside the deleted parent explanation in %s mode',
    async themeId => {
      const user = userEvent.setup();
      const repository = createRepository();
      renderCellsTable({
        cellsRepository: repository,
        themeId,
        initialNodes: [createBinNode('standalone.txt'), createBinNode('nested.txt', 'Reports/nested.txt')],
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select standalone.txt'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select nested.txt'}));
      await user.click(screen.getByRole('button', {name: 'Restore'}));
      const confirmation = await screen.findByRole('dialog');
      expect(within(confirmation).getByText(/The 2 items will be restored and available again/)).toBeInTheDocument();
      expect(
        within(confirmation).getByText(/The folder Reports with all its files will be restored/),
      ).toBeInTheDocument();
      await user.click(within(confirmation).getByRole('button', {name: 'Restore selected items'}));

      await waitFor(() => {
        return expect(repository.restoreNodes).toHaveBeenCalledWith({uuids: ['standalone.txt-id', 'folder-uuid']});
      });
    },
  );

  it('does not send a request when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const repository = createRepository();
    renderCellsTable({cellsRepository: repository, initialNodes: [createBinNode('a.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Cancel'}));

    expect(repository.restoreNodes).not.toHaveBeenCalled();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('keeps the selection, asks for a Bin refresh and blocks other bulk actions when the request fails', async () => {
    const user = userEvent.setup();
    const repository = createRepository({restoreNodes: jest.fn().mockRejectedValue(new Error('network'))});
    renderCellsTable({
      cellsRepository: repository,
      onRefreshAndReportSuccess: jest.fn().mockResolvedValue(true),
      initialNodes: [createBinNode('a.txt')],
    });

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    await user.click(screen.getByRole('button', {name: 'Restore'}));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', {name: 'Restore'}));

    expect(
      await screen.findByText('Something went wrong, please try again later and refresh the list.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Refresh Bin'})).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Restore'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Delete permanently'})).not.toBeInTheDocument();
  });

  it('groups Delete permanently and Restore together on the right of the selection bar', async () => {
    const user = userEvent.setup();
    renderCellsTable({initialNodes: [createBinNode('a.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
    const actions = screen.getByRole('button', {name: 'Restore'}).parentElement;

    expect(actions).toBe(screen.getByRole('button', {name: 'Delete permanently'}).parentElement);
    expect(actions).toHaveStyle({marginLeft: 'auto'});
    expect(screen.getByRole('button', {name: 'Restore'})).not.toHaveStyle({marginLeft: 'auto'});
    expect(screen.getByRole('button', {name: 'Delete permanently'})).not.toHaveStyle({marginLeft: 'auto'});
  });

  it.each([
    {location: 'in the Bin', hash: binHash},
    {location: 'in the files', hash: '#/conversation/conversation-id@example.com/files'},
  ])('does not offer row selection to a viewer $location because every bulk action is restricted', ({hash}) => {
    window.location.hash = hash;
    renderCellsTable({
      selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER,
      initialNodes: [createBinNode('a.txt')],
    });

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('does not offer Restore when selection is out of scope', () => {
    renderCellsTable({selectionEnabled: false, initialNodes: [createBinNode('a.txt')]});

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Restore'})).not.toBeInTheDocument();
  });

  it.each([THEME_ID.LIGHT, THEME_ID.DARK])(
    'keeps bulk delete available without offering bulk restore when its separate flag is off in theme %s',
    async themeId => {
      const user = userEvent.setup();
      const repository = createRepository();
      renderCellsTable({
        cellsRepository: repository,
        isBulkRestoreEnabled: false,
        initialNodes: [createBinNode('a.txt'), createBinNode('b.txt')],
        themeId,
      });

      await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));
      await user.click(screen.getByRole('checkbox', {name: 'Select b.txt'}));

      expect(
        screen.getByRole('button', {name: translateSelectionForTest('cells.options.deletePermanently')}),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', {name: translateSelectionForTest('cells.options.restore')}),
      ).not.toBeInTheDocument();
      expect(repository.restoreNodes).not.toHaveBeenCalled();
    },
  );

  it('does not offer Restore outside the Bin', async () => {
    window.location.hash = '#/conversation/conversation-id@example.com/files';
    const user = userEvent.setup();
    renderCellsTable({initialNodes: [createBinNode('a.txt')]});

    await user.click(screen.getByRole('checkbox', {name: 'Select a.txt'}));

    expect(screen.queryByRole('button', {name: 'Restore'})).not.toBeInTheDocument();
  });
});
