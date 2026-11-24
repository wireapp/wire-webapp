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

import {
  DragEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FunctionComponent,
  type ReactElement,
} from 'react';

import {flexRender, getCoreRowModel, type Header, useReactTable} from '@tanstack/react-table';
import {RestActionStatus, type RestPerformActionResponse} from 'cells-sdk-ts';
import {createPortal} from 'react-dom';
import {Maybe, maybe} from 'true-myth';

import {
  createBulkDownloadOperation,
  resolveBulkDownloadSelection,
  type BulkDownloadRejectionReason,
  type BulkDownloadOperationState,
} from './bulkDownloadOperation';
import {bulkMoveReducer} from './bulkMoveState';
import {CellsBulkMovePreviewModal} from './cellsBulkMovePreviewModal/cellsBulkMovePreviewModal';
import {normalizeCellsPath} from './cellsBulkMovePreviewModal/normalizeCellsPath';
import {CellsBulkMoveToBinConfirmationModal} from './cellsBulkMoveToBinConfirmationModal';
import {CellsFilePreviewModal} from './cellsFilePreviewModal/cellsFilePreviewModal';
import {
  bulkActionButtonStyles,
  clearSelectionButtonStyles,
  folderDropOverlayDescriptionStyles,
  folderDropOverlayFolderNameStyles,
  folderDropOverlayStyles,
  folderDropOverlayTitleStyles,
  folderDropTargetRowStyles,
  headerCellStyles,
  selectionHeaderCellStyles,
  moveOutcomeMessageStyles,
  tableActionsCellStyles,
  tableCellRow,
  tableCellStyles,
  selectedTableCellRowStyles,
  selectionActionsStyles,
  selectionBarContainerStyles,
  selectionBarStyles,
  selectionCountStyles,
  selectionSizeStyles,
  tableStyles,
  wrapperWithRowsStyles,
  wrapperStyles,
} from './cellsTable.styles';
import {getCellsTableColumns, getCellsTableDataCellLabels} from './cellsTableColumns/cellsTableColumns';
import {CellsFilePreviewModalProvider} from './common/cellsFilePreviewModalContext/cellsFilePreviewModalContext';
import {getBulkMoveOutcomeEvidence} from './getBulkMoveOutcomeEvidence';
import {
  getDriveDragNodes,
  hasSameSelection,
  INTERNAL_DRIVE_DRAG_TYPE,
  type CapturedDriveDrag,
} from './getDriveDragNodes';
import {getPermanentDeleteStatusKind} from './getPermanentDeleteStatusKind';
import {resolveRestoreTargets} from './restoreBinSelection/resolveRestoreTargets';
import {showBulkRestoreModal} from './restoreBinSelection/showBulkRestoreModal';
import {useBulkRestore, type BulkRestoreReviewReason} from './restoreBinSelection/useBulkRestore';
import {usePermanentDeleteReconciliation} from './usePermanentDeleteReconciliation';

import {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {driveBulkRestoreFeatureToggleName} from '../../../../featureToggles/startupFeatureToggleNames';
import {useApplicationContext} from '../../../../page/rootProvider';
import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import type {Conversation} from '../../../../repositories/entity/conversation';
import {CellNode, CellNodeType} from '../../../../types/cellNode';
import {ArrowIcon} from '../../../../uiKit/dataDisplay/icon/arrowIcon';
import {CloseIcon} from '../../../../uiKit/dataDisplay/icon/closeIcon';
import {TrashIcon} from '../../../../uiKit/dataDisplay/icon/trashIcon';
import {UploadIcon} from '../../../../uiKit/dataDisplay/icon/uploadIcon';
import {Button, ButtonVariant} from '../../../../uiKit/inputs/button/button';
import {downloadBlob, formatBytes} from '../../../../util/util';
import {PrimaryModal, removeCurrentModal, usePrimaryModalState} from '../../../modals/primaryModal';
import {getCellsBackgroundActionEvidence} from '../common/cellsBackgroundActionPolling/cellsBackgroundActionJobs';
import type {CellsBackgroundActionOutcome} from '../common/cellsBackgroundActionPolling/cellsBackgroundActionPolling';
import {createBulkJobPollingPolicy} from '../common/cellsBackgroundActionPolling/createBulkJobPollingPolicy';
import {
  CELLS_ACTION,
  canPerformCellsAction,
  useCellsActionPermissions,
} from '../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {CellsSortDirection} from '../common/cellsSortIcon/cellsSortIcon';
import {getCellsApiPath} from '../common/getCellsApiPath/getCellsApiPath';
import {getCellsFilesPath} from '../common/getCellsFilesPath/getCellsFilesPath';
import {isInRecycleBin} from '../common/recycleBin/recycleBin';
import {CellsSortField, SORTABLE_COLUMN_FIELD, toAriaSort} from '../common/useCellsSorting/useCellsSorting';
import {getSharedDriveDroppedFiles} from '../getSharedDriveDroppedFiles';
import {getBackgroundActionStatusKind} from '../sharedDriveBackgroundActionController';
import {moveStatusMessageKey} from '../sharedDriveMoveStatusMessages';
import {
  useSharedDriveUploadStatus,
  type SharedDriveMoveStatus,
  type SharedDriveMoveStatusKind,
  type SharedDriveMoveSummary,
} from '../sharedDriveUploadStatusContext';
import {useBulkActionStatusReporter} from '../useBulkActionStatusReporter';

type BulkDownloadViewState = BulkDownloadOperationState | {readonly kind: 'ready'};

interface CellsTableProps {
  nodes: CellNode[];
  isNodesLoading: boolean;
  cellsRepository: CellsRepository;
  conversation: Conversation;
  conversationQualifiedId: QualifiedId;
  conversationName: string;
  onRefresh: () => void;
  onRefreshAndReportSuccess: () => Promise<boolean>;
  onRefreshAfterBulkMoveToBinOutcome: () => Promise<boolean>;
  onCloseSearchView?: () => void;
  folderDropResetKey?: number;
  onFolderDropTargetChange?: (folderName: string | null) => void;
  onDropFilesToFolder?: (files: readonly File[], uploadPath: string) => void;
  onDropReadError: () => void;
  getDirectionFor: (field: CellsSortField) => CellsSortDirection | undefined;
  isSortingEnabled: boolean;
  onToggleSort: (field: CellsSortField) => void;
  selectionEnabled: boolean;
  selectionScopeKey: string;
  selectionBarAnchor: HTMLElement | null;
  random?: () => number;
}

interface CellsTableHeaderCellProps {
  header: Header<CellNode, unknown>;
  getDirectionFor: (field: CellsSortField) => CellsSortDirection | undefined;
  isSortingEnabled: boolean;
}

const CellsTableHeaderCell: FunctionComponent<CellsTableHeaderCellProps> = ({
  header,
  getDirectionFor,
  isSortingEnabled,
}: CellsTableHeaderCellProps) => {
  const sortField = SORTABLE_COLUMN_FIELD[header.column.id];
  const ariaSort =
    isSortingEnabled && typeof sortField === 'string' && sortField.length > 0
      ? toAriaSort(getDirectionFor(sortField))
      : undefined;

  return (
    <th
      css={header.column.id === 'selection' ? selectionHeaderCellStyles : headerCellStyles}
      aria-sort={ariaSort}
      style={{
        width: header.id === 'name' ? undefined : header.getSize(),
      }}
    >
      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
    </th>
  );
};

const dragEventContainsFiles = (event: DragEvent<HTMLElement>): boolean => {
  return Array.from(event.dataTransfer.types).includes('Files');
};

const getSelectedFilesTotalSize = (nodes: CellNode[]): Maybe<number> => {
  if (nodes.length === 0) {
    return Maybe.nothing();
  }

  let totalBytes = 0;
  for (const node of nodes) {
    if (node.type !== CellNodeType.FILE || maybe.isNothing(node.sizeBytes)) {
      return Maybe.nothing();
    }

    const fileBytes = node.sizeBytes.value;
    if (!Number.isSafeInteger(fileBytes) || fileBytes < 0) {
      return Maybe.nothing();
    }

    totalBytes += fileBytes;
    if (!Number.isSafeInteger(totalBytes)) {
      return Maybe.nothing();
    }
  }

  return Maybe.just(totalBytes);
};

const preventDefaultFileDrop = (event: DragEvent<HTMLElement>): void => {
  event.preventDefault();
  event.stopPropagation();
};

// Selecting rows only makes sense when at least one of these is available, e.g. never for viewers.
const BULK_ACTIONS = [CELLS_ACTION.MOVE, CELLS_ACTION.DELETE, CELLS_ACTION.RESTORE, CELLS_ACTION.DOWNLOAD];

const getBulkArchiveParentPath = (): string => {
  const currentPath = getCellsFilesPath();
  return currentPath.trim().length > 0 ? currentPath : 'wire-cells-web';
};

const readArchiveBlob = async (stream: ReadableStream<Uint8Array>): Promise<Blob> => {
  const reader = stream.getReader();
  const chunks: ArrayBuffer[] = [];

  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      const chunk = new ArrayBuffer(value.byteLength);
      new Uint8Array(chunk).set(value);
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  return new Blob(chunks, {type: 'application/zip'});
};

interface CapturedBulkMoveToBinSelection {
  nodeIds: string[];
  scopeKey: string;
  summary: SharedDriveMoveSummary;
}

type BulkMoveToBinReviewReason = 'request-failed' | 'partial' | 'job-failed' | 'status-unknown' | 'refresh-failed';

const bulkMoveToBinReviewReasonByStatus: Readonly<
  Partial<Record<SharedDriveMoveStatusKind, BulkMoveToBinReviewReason>>
> = {
  'request-failed': 'request-failed',
  partial: 'partial',
  failed: 'job-failed',
};

const getMoveToBinJobUuids = (response: RestPerformActionResponse): readonly string[] => {
  return response.Status === RestActionStatus.Background
    ? getCellsBackgroundActionEvidence(response, 'delete').jobUuids
    : [];
};

const getImmediateMoveToBinStatusKind = (response: RestPerformActionResponse): SharedDriveMoveStatusKind => {
  return response.Status === RestActionStatus.Performed ? 'completed' : 'status-unknown';
};

export const CellsTable = ({
  nodes,
  isNodesLoading,
  cellsRepository,
  conversation,
  conversationQualifiedId,
  conversationName,
  onRefresh,
  onRefreshAndReportSuccess,
  onRefreshAfterBulkMoveToBinOutcome,
  onCloseSearchView,
  folderDropResetKey,
  onFolderDropTargetChange,
  onDropFilesToFolder,
  onDropReadError,
  getDirectionFor,
  isSortingEnabled,
  onToggleSort,
  selectionEnabled,
  selectionScopeKey,
  selectionBarAnchor,
  random = Math.random,
}: CellsTableProps): ReactElement => {
  const {clock, fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const {
    updateMoveStatus: publishMoveStatus,
    getMoveStatus,
    tryStartMove,
    finishMove,
    isMoveActive,
    isMoveStatusCurrent,
    getMoveOperation,
    setMoveJobUuids,
    createMoveStatusId,
    clearMoveStatus,
    observeBackgroundAction,
    requestEmptyBinRefresh,
  } = useSharedDriveUploadStatus();
  const currentConversationQualifiedId = `${conversationQualifiedId.id}@${conversationQualifiedId.domain}`;
  const currentRestoreStatus = getMoveStatus(currentConversationQualifiedId);
  const restoreReviewReasonByStatus: Readonly<Partial<Record<SharedDriveMoveStatusKind, BulkRestoreReviewReason>>> = {
    'request-failed': 'request-failed',
    partial: 'partial',
    failed: 'failed',
    'status-unknown': 'status-unknown',
    'finished-unknown': 'refresh-failed',
  };
  const restoreReviewReason =
    maybe.isJust(currentRestoreStatus) && currentRestoreStatus.value.action === 'restore'
      ? restoreReviewReasonByStatus[currentRestoreStatus.value.kind]
      : undefined;
  const attachedRestoreStatusId = useRef<Maybe<string>>(Maybe.nothing());
  const currentDeleteStatus = getMoveStatus(currentConversationQualifiedId);
  const deleteNeedsReviewAttachment =
    maybe.isJust(currentDeleteStatus) &&
    currentDeleteStatus.value.action === 'permanentDelete' &&
    currentDeleteStatus.value.kind !== 'processing' &&
    currentDeleteStatus.value.kind !== 'completed' &&
    currentDeleteStatus.value.onReview === undefined;
  const attachedDeleteStatusId = useRef<Maybe<string>>(Maybe.nothing());
  const updateMoveStatus = useCallback(
    (status: Omit<SharedDriveMoveStatus, 'conversationQualifiedId'>): void => {
      const operation = getMoveOperation(status.id);
      if (operation !== undefined) {
        publishMoveStatus({...status, conversationQualifiedId: operation.status.conversationQualifiedId});
      }
    },
    [getMoveOperation, publishMoveStatus],
  );
  const observeBackgroundJobs = useCallback(
    ({
      actionName,
      statusId,
      summary,
      jobUuids,
      onOutcome,
    }: {
      readonly actionName: 'move' | 'delete';
      readonly statusId: string;
      readonly summary: SharedDriveMoveSummary;
      readonly jobUuids: readonly string[];
      readonly onOutcome: (outcome: CellsBackgroundActionOutcome) => void;
    }): void => {
      setMoveJobUuids(statusId, jobUuids);
      observeBackgroundAction({
        actionName,
        fireAndForgetInvoker,
        status: {
          id: statusId,
          conversationQualifiedId: currentConversationQualifiedId,
          kind: 'processing',
          ...summary,
        },
        jobUuids,
        cellsRepository,
        clock,
        pollingPolicy: createBulkJobPollingPolicy(random),
        onOutcome,
      });
    },
    [
      cellsRepository,
      clock,
      currentConversationQualifiedId,
      fireAndForgetInvoker,
      observeBackgroundAction,
      random,
      setMoveJobUuids,
    ],
  );
  const activeMoveStatusId = useRef<Maybe<string>>(Maybe.nothing());
  const isTableMounted = useRef(true);
  useEffect(() => {
    isTableMounted.current = true;
    return () => {
      isTableMounted.current = false;
    };
  }, []);
  const canPerformCurrentDriveAction = useCellsActionPermissions();
  const bulkDownloadOperation = useMemo(() => {
    return createBulkDownloadOperation(request => {
      return cellsRepository.downloadSelectionArchive(request);
    });
  }, [cellsRepository]);
  const [bulkDownloadState, setBulkDownloadState] = useState<BulkDownloadViewState>({kind: 'idle'});
  const downloadAbortController = useRef<AbortController | null>(null);
  useEffect(() => {
    const unsubscribe = bulkDownloadOperation.subscribe(setBulkDownloadState);
    return () => {
      unsubscribe();
      downloadAbortController.current?.abort();
    };
  }, [bulkDownloadOperation]);
  const canPerformAnyBulkAction = BULK_ACTIONS.some(action => {
    return canPerformCurrentDriveAction(action);
  });
  const isSelectionEnabled = selectionEnabled && canPerformAnyBulkAction;
  const isBulkRestoreEnabled = isSelectionEnabled && isFeatureToggleEnabled(driveBulkRestoreFeatureToggleName);
  const activeDriveDrag = useRef<CapturedDriveDrag | null>(null);
  const isDropMoveSubmitting = useRef(false);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(() => {
    return new Set();
  });
  const [isBulkMoveToBinConfirmationOpen, setIsBulkMoveToBinConfirmationOpen] = useState(false);
  const [capturedBulkMoveToBin, setCapturedBulkMoveToBin] = useState<CapturedBulkMoveToBinSelection | null>(null);
  const [isBulkMoveToBinPending, setIsBulkMoveToBinPending] = useState(false);
  const [isBulkMoveToBinNeedsReview, setIsBulkMoveToBinNeedsReview] = useState(false);
  const [isRefreshingBulkMoveToBin, setIsRefreshingBulkMoveToBin] = useState(false);
  const [bulkMoveToBinReviewReason, setBulkMoveToBinReviewReason] = useState<BulkMoveToBinReviewReason | null>(null);
  const isBulkMoveToBinPendingRef = useRef(false);
  const latestSelectionScopeKey = useRef(selectionScopeKey);
  latestSelectionScopeKey.current = selectionScopeKey;
  const previousSelectionScopeKey = useRef(selectionScopeKey);
  const [isBulkMovePreviewOpen, setIsBulkMovePreviewOpen] = useState(false);
  const [moveState, dispatchMove] = useReducer(bulkMoveReducer, {kind: 'idle'});
  const isBulkMoveRequestPending = moveState.kind === 'request-pending';
  const isBackgroundMovePending = moveState.kind === 'background-pending';
  const isBulkMoveOutcomeUnresolved = moveState.kind === 'needs-review';
  const isBackgroundMoveError = moveState.kind === 'needs-review' && moveState.reason === 'failed';
  const isBackgroundMoveStatusUnknown = moveState.kind === 'needs-review' && moveState.reason === 'status-unknown';
  const isBackgroundMoveRetryBlocked = moveState.kind === 'needs-review' && moveState.reason !== 'status-unknown';
  const isRefreshingBulkMoveOutcome = moveState.kind === 'needs-review' && moveState.refresh === 'refreshing';
  const didBulkMoveOutcomeRefreshFail = moveState.kind === 'needs-review' && moveState.refresh === 'failed';
  const currentMoveStatus = getMoveStatus(currentConversationQualifiedId);
  useEffect(() => {
    if (moveState.kind !== 'idle' || !isMoveActive || maybe.isNothing(currentMoveStatus)) {
      return;
    }
    const status = currentMoveStatus.value;
    if (status.action !== 'move' || status.kind === 'processing' || status.kind === 'completed') {
      return;
    }
    activeMoveStatusId.current = Maybe.just(status.id);
    dispatchMove({type: 'needs-review', reason: status.kind});
  }, [currentMoveStatus, isMoveActive, moveState.kind]);
  const isMovePendingRef = useRef(false);
  isMovePendingRef.current = isBulkMoveRequestPending || isBackgroundMovePending;
  const selectedNodeIdsRef = useRef(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const selectionScopeKeyRef = useRef(selectionScopeKey);
  selectionScopeKeyRef.current = selectionScopeKey;
  const canPerformCurrentDriveActionRef = useRef(canPerformCurrentDriveAction);
  canPerformCurrentDriveActionRef.current = canPerformCurrentDriveAction;
  const permanentDeleteModalId = useId();
  const bulkDownloadDescriptionId = useId();
  const permanentDeleteStatusReporter = useBulkActionStatusReporter(
    'permanentDelete',
    currentConversationQualifiedId,
    () => {
      fireAndForgetInvoker.fireAndForget(async () => {
        await handleRefreshAfterPermanentDeleteReview();
      });
    },
  );
  const handlePermanentDeleteCompleted = (): void => {
    permanentDeleteStatusReporter.report('completed');
    setSelectedNodeIds(new Set());
  };
  const permanentDelete = usePermanentDeleteReconciliation({
    cellsRepository,
    clock,
    fireAndForgetInvoker,
    isCurrentScope: (scopeKey, path) => {
      return isInRecycleBin() && getCellsFilesPath() === path && selectionScopeKeyRef.current === scopeKey;
    },
    visibleNodeIds: nodes.map(node => {
      return node.id;
    }),
    isNodesLoading,
    onRefresh,
    onRefreshAndReportSuccess,
    onDeleteCompleted: handlePermanentDeleteCompleted,
    onReconciliationCompleted: handlePermanentDeleteCompleted,
    onReviewResolved: () => {
      permanentDeleteStatusReporter.clear();
      setSelectedNodeIds(new Set());
    },
    onContinueAfterViewLeave: continuation => {
      if (continuation.kind === 'terminal') {
        const {onReview: _onReview, isReviewing: _isReviewing, ...status} = continuation.status;
        publishMoveStatus({...status, kind: continuation.statusKind});
        return;
      }
      setMoveJobUuids(continuation.status.id, continuation.jobUuids);
      observeBackgroundAction({
        actionName: 'delete',
        fireAndForgetInvoker,
        cellsRepository,
        status: continuation.status,
        jobUuids: continuation.jobUuids,
        clock,
        pollingPolicy: createBulkJobPollingPolicy(random),
        onOutcome: () => {
          return undefined;
        },
      });
    },
    reportError: error => {
      console.error(error);
    },
  });
  const {
    isPending: isPermanentDeletePending,
    isRejected: isPermanentDeleteRejected,
    isUnresolved: isPermanentDeleteUnresolved,
    isReconciling: isPermanentDeleteReconciling,
    isRefreshingReview: isPermanentDeleteRefreshingReview,
    reviewReason: permanentDeleteReviewReason,
    deletePermanently,
    refreshReview: handleRefreshAfterPermanentDeleteReview,
    resumeReview: resumePermanentDeleteReview,
    cancel: cancelPermanentDeleteReconciliation,
    clearRejection: clearPermanentDeleteRejection,
    reset: resetPermanentDeleteReconciliation,
  } = permanentDelete;
  const bulkRestoreModalId = useId();
  const restoreStatusReporter = useBulkActionStatusReporter('restore', currentConversationQualifiedId, () => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await bulkRestore.refreshReview();
    });
  });
  const bulkRestore = useBulkRestore({
    cellsRepository,
    clock,
    random,
    conversationQualifiedId,
    isCurrentScope: scopeKey => {
      return isInRecycleBin() && selectionScopeKeyRef.current === scopeKey;
    },
    onRefreshAndReportSuccess,
    onRestoreSettled: () => {
      setSelectedNodeIds(new Set());
    },
    onStatusChange: restoreStatusReporter.report,
    onStatusCleared: restoreStatusReporter.clear,
    observeBackgroundAction,
    fireAndForgetInvoker,
    setBackgroundActionJobUuids: setMoveJobUuids,
    publishStatus: publishMoveStatus,
    reportError: error => {
      console.error(error);
    },
  });
  const {reset: resetBulkRestore} = bulkRestore;
  const setPermanentDeleteReviewing = permanentDeleteStatusReporter.setReviewing;
  useEffect(() => {
    setPermanentDeleteReviewing(isPermanentDeleteRefreshingReview);
  }, [isPermanentDeleteRefreshingReview, setPermanentDeleteReviewing]);
  const setRestoreReviewing = restoreStatusReporter.setReviewing;
  const {
    isRefreshingReview: isRestoreRefreshingReview,
    reviewReason: restoreReviewReasonFromHook,
    resumeReview,
  } = bulkRestore;
  const {attachReviewStatus} = restoreStatusReporter;
  useEffect(() => {
    setRestoreReviewing(isRestoreRefreshingReview);
  }, [isRestoreRefreshingReview, setRestoreReviewing]);
  const reportPermanentDeleteStatus = permanentDeleteStatusReporter.report;
  const isPermanentDeleteStatusProcessing = permanentDeleteStatusReporter.isProcessing;
  useEffect(() => {
    const permanentDeleteStatusKind = getPermanentDeleteStatusKind({
      isPending: isPermanentDeletePending,
      isRejected: isPermanentDeleteRejected,
      isUnresolved: isPermanentDeleteUnresolved,
      isReconciling: isPermanentDeleteReconciling,
      reviewReason: permanentDeleteReviewReason,
    });
    if (maybe.isJust(permanentDeleteStatusKind)) {
      reportPermanentDeleteStatus(permanentDeleteStatusKind.value);
      return;
    }
    // The reconciliation state was reset (e.g. the user navigated away) before an outcome was known.
    if (isPermanentDeleteStatusProcessing()) {
      reportPermanentDeleteStatus('status-unknown');
    }
  }, [
    isPermanentDeletePending,
    isPermanentDeleteReconciling,
    isPermanentDeleteRejected,
    isPermanentDeleteStatusProcessing,
    isPermanentDeleteUnresolved,
    permanentDeleteReviewReason,
    reportPermanentDeleteStatus,
  ]);
  const backgroundMoveJobUuids = maybe.isJust(activeMoveStatusId.current)
    ? (getMoveOperation(activeMoveStatusId.current.value)?.jobUuids ?? [])
    : [];

  useEffect(() => {
    const didSelectionScopeChange = previousSelectionScopeKey.current !== selectionScopeKey;
    previousSelectionScopeKey.current = selectionScopeKey;
    activeDriveDrag.current = null;

    const activeOperation = maybe.isJust(activeMoveStatusId.current)
      ? getMoveOperation(activeMoveStatusId.current.value)
      : undefined;
    const isMoveStillCurrent: boolean =
      activeOperation !== undefined &&
      Boolean(isMoveStatusCurrent(activeOperation.status.conversationQualifiedId, activeOperation.status.id));
    if (didSelectionScopeChange && !isMoveStillCurrent) {
      activeMoveStatusId.current = Maybe.nothing();
      dispatchMove({type: 'resolved'});
      setIsBulkMovePreviewOpen(false);
    }

    if (isMovePendingRef.current) {
      return cancelPermanentDeleteReconciliation;
    }

    if (isBulkMoveToBinPendingRef.current) {
      if (didSelectionScopeChange) {
        setSelectedNodeIds(new Set());
        setIsBulkMoveToBinConfirmationOpen(false);
      }
      return cancelPermanentDeleteReconciliation;
    }

    resetPermanentDeleteReconciliation();
    resetBulkRestore();
    setSelectedNodeIds(new Set());
    setIsBulkMovePreviewOpen(false);
    setIsBulkMoveToBinConfirmationOpen(false);
    setCapturedBulkMoveToBin(null);
    setIsBulkMoveToBinNeedsReview(false);
    setIsRefreshingBulkMoveToBin(false);
    setBulkMoveToBinReviewReason(null);
    if (usePrimaryModalState.getState().currentModalId === permanentDeleteModalId) {
      removeCurrentModal();
    }
    if (usePrimaryModalState.getState().currentModalId === bulkRestoreModalId) {
      removeCurrentModal();
    }
    return cancelPermanentDeleteReconciliation;
  }, [
    bulkRestoreModalId,
    cancelPermanentDeleteReconciliation,
    getMoveOperation,
    isMoveStatusCurrent,
    permanentDeleteModalId,
    resetBulkRestore,
    resetPermanentDeleteReconciliation,
    selectionScopeKey,
    isSelectionEnabled,
  ]);

  useEffect(() => {
    if (!isInRecycleBin() || restoreReviewReason === undefined || maybe.isNothing(currentRestoreStatus)) {
      return;
    }
    if (restoreReviewReasonFromHook === null) {
      resumeReview(restoreReviewReason);
    }
    if (
      maybe.isNothing(attachedRestoreStatusId.current) ||
      attachedRestoreStatusId.current.value !== currentRestoreStatus.value.id
    ) {
      attachedRestoreStatusId.current = Maybe.just(currentRestoreStatus.value.id);
      attachReviewStatus(currentRestoreStatus.value);
    }
  }, [
    attachReviewStatus,
    currentRestoreStatus,
    restoreReviewReason,
    restoreReviewReasonFromHook,
    resumeReview,
    selectionScopeKey,
  ]);

  const {attachReviewStatus: attachPermanentDeleteReviewStatus} = permanentDeleteStatusReporter;
  useEffect(() => {
    if (!isInRecycleBin() || !deleteNeedsReviewAttachment || maybe.isNothing(currentDeleteStatus)) {
      attachedDeleteStatusId.current = Maybe.nothing();
      return;
    }
    if (
      maybe.isNothing(attachedDeleteStatusId.current) ||
      attachedDeleteStatusId.current.value !== currentDeleteStatus.value.id
    ) {
      attachedDeleteStatusId.current = Maybe.just(currentDeleteStatus.value.id);
      resumePermanentDeleteReview(currentDeleteStatus.value, selectionScopeKey, getCellsFilesPath());
      attachPermanentDeleteReviewStatus(currentDeleteStatus.value);
    }
  }, [
    attachPermanentDeleteReviewStatus,
    currentDeleteStatus,
    deleteNeedsReviewAttachment,
    resumePermanentDeleteReview,
    selectionScopeKey,
  ]);

  useEffect(() => {
    return () => {
      if (usePrimaryModalState.getState().currentModalId === permanentDeleteModalId) {
        removeCurrentModal();
      }
      if (usePrimaryModalState.getState().currentModalId === bulkRestoreModalId) {
        removeCurrentModal();
      }
    };
  }, [bulkRestoreModalId, permanentDeleteModalId]);

  const handleBulkMoveRequestError = (id: string): void => {
    const operation = getMoveOperation(id);
    if (operation === undefined || !isMoveStatusCurrent(operation.status.conversationQualifiedId, id)) {
      return;
    }
    updateMoveStatus({...operation.status, kind: 'request-failed'});
    if (!isTableMounted.current) {
      return;
    }
    dispatchMove({type: 'needs-review', reason: 'request-failed'});
    setIsBulkMovePreviewOpen(false);
  };

  const handleRefreshAfterBulkMoveOutcome = async (): Promise<void> => {
    if (isRefreshingBulkMoveOutcome) {
      return;
    }

    dispatchMove({type: 'refresh-started'});
    const wasRefreshSuccessful = await onRefreshAndReportSuccess();
    if (!wasRefreshSuccessful) {
      dispatchMove({type: 'refresh-failed'});
      return;
    }

    if (maybe.isJust(activeMoveStatusId.current)) {
      clearMoveStatus(activeMoveStatusId.current.value);
    }
    activeMoveStatusId.current = Maybe.nothing();
    setSelectedNodeIds(new Set());
    dispatchMove({type: 'resolved'});
    setIsBulkMovePreviewOpen(false);
  };

  const handleBulkMoveStart = (summary: SharedDriveMoveSummary): Maybe<string> => {
    const id = createMoveStatusId();
    if (!tryStartMove({id, kind: 'processing', conversationQualifiedId: currentConversationQualifiedId, ...summary})) {
      return Maybe.nothing();
    }
    activeMoveStatusId.current = Maybe.just(id);
    dispatchMove({type: 'request-started'});
    return Maybe.just(id);
  };

  const completeMoveToFolder = (moveStatusId: string, closePreview: boolean): void => {
    finishMove(moveStatusId);
    activeMoveStatusId.current = Maybe.nothing();
    if (!isTableMounted.current) {
      return;
    }
    dispatchMove({type: 'resolved'});
    if (closePreview) {
      setIsBulkMovePreviewOpen(false);
    }
    onRefresh();
  };

  const handleBackgroundMoveOutcome = (outcome: CellsBackgroundActionOutcome, moveStatusId: string): void => {
    if (outcome === 'all-finished') {
      completeMoveToFolder(moveStatusId, true);
      return;
    }
    if (!isTableMounted.current) {
      return;
    }

    if (outcome === 'mixed-terminal' || outcome === 'all-failed') {
      activeMoveStatusId.current = Maybe.just(moveStatusId);
      dispatchMove({type: 'needs-review', reason: outcome === 'mixed-terminal' ? 'partial' : 'failed'});
      setIsBulkMovePreviewOpen(false);
      return;
    }

    activeMoveStatusId.current = Maybe.just(moveStatusId);
    dispatchMove({type: 'needs-review', reason: 'status-unknown'});
    setIsBulkMovePreviewOpen(false);
  };

  const startBackgroundMoveObservation = (
    moveStatusId: string,
    summary: SharedDriveMoveSummary,
    jobUuids: readonly string[],
  ): void => {
    observeBackgroundJobs({
      actionName: 'move',
      statusId: moveStatusId,
      summary,
      jobUuids,
      onOutcome: outcome => {
        const conversation = getMoveOperation(moveStatusId)?.status.conversationQualifiedId;
        if (conversation !== undefined && isMoveStatusCurrent(conversation, moveStatusId)) {
          handleBackgroundMoveOutcome(outcome, moveStatusId);
        }
      },
    });
  };

  useEffect(() => {
    const currentNodeIds = new Set<string>();
    for (const node of nodes) {
      currentNodeIds.add(node.id);
    }
    setSelectedNodeIds(currentSelection => {
      const nextSelection = new Set(currentSelection);
      for (const nodeId of currentSelection) {
        if (!currentNodeIds.has(nodeId)) {
          nextSelection.delete(nodeId);
        }
      }
      return nextSelection.size === currentSelection.size ? currentSelection : nextSelection;
    });
  }, [nodes]);

  const handleBulkMoveResult = (response: RestPerformActionResponse, moveStatusId: string): boolean => {
    const operation = getMoveOperation(moveStatusId);
    if (operation === undefined || !isMoveStatusCurrent(operation.status.conversationQualifiedId, moveStatusId)) {
      return false;
    }
    const summary = operation.status;
    const outcomeEvidence = getBulkMoveOutcomeEvidence(
      response.AffectedNodes,
      summary.items.map(({id}) => {
        return id;
      }),
    );
    const moveEvidence = getCellsBackgroundActionEvidence(response, 'move');
    const hasFinishedMoveJobs = (response.BackgroundActions?.length ?? 0) > 0 && moveEvidence.hasCompleted;
    // Cells 5.0.3 returns awaited job statuses without AffectedNodes.
    const isMoveComplete =
      outcomeEvidence === 'complete' || (response.AffectedNodes === undefined && hasFinishedMoveJobs);
    if (response.Status === RestActionStatus.Performed && !isMoveComplete) {
      updateMoveStatus({
        ...summary,
        kind: outcomeEvidence === 'partial' ? 'partial' : 'finished-unknown',
      });
      activeMoveStatusId.current = Maybe.just(moveStatusId);
      if (isTableMounted.current) {
        dispatchMove({type: 'needs-review', reason: outcomeEvidence === 'partial' ? 'partial' : 'finished-unknown'});
        setIsBulkMovePreviewOpen(false);
      }
      return false;
    }

    if (response.Status === RestActionStatus.Performed) {
      updateMoveStatus({...summary, kind: 'completed'});
      completeMoveToFolder(moveStatusId, false);
      return true;
    }

    const uniqueMoveJobUuids = [...moveEvidence.jobUuids];
    if (uniqueMoveJobUuids.length === 0) {
      updateMoveStatus({...summary, kind: 'status-unknown'});
      activeMoveStatusId.current = Maybe.just(moveStatusId);
      if (isTableMounted.current) {
        dispatchMove({type: 'needs-review', reason: 'status-unknown'});
        setIsBulkMovePreviewOpen(false);
      }
      return false;
    }

    setMoveJobUuids(moveStatusId, uniqueMoveJobUuids);
    if (isTableMounted.current) {
      dispatchMove({type: 'background-started'});
    }
    updateMoveStatus({...summary, kind: 'processing'});
    startBackgroundMoveObservation(moveStatusId, summary, uniqueMoveJobUuids);
    return false;
  };

  const handleRetryBackgroundMoveStatus = (): void => {
    if (backgroundMoveJobUuids.length === 0 || maybe.isNothing(activeMoveStatusId.current)) {
      return;
    }

    dispatchMove({type: 'background-started'});
    const moveStatusId = activeMoveStatusId.current.value;
    const operation = getMoveOperation(moveStatusId);
    if (operation !== undefined) {
      updateMoveStatus({
        ...operation.status,
        kind: 'processing',
      });
      startBackgroundMoveObservation(moveStatusId, operation.status, operation.jobUuids);
    }
  };

  const isSelectionDisabled =
    isMoveActive ||
    isBulkMoveRequestPending ||
    isBackgroundMovePending ||
    isBulkMoveToBinPending ||
    bulkRestore.isPending ||
    isPermanentDeletePending ||
    isPermanentDeleteUnresolved;

  const handleToggleSelection = (nodeId: string, isSelected: boolean): void => {
    if (isSelectionDisabled) {
      return;
    }
    activeDriveDrag.current = null;
    clearPermanentDeleteRejection();
    setSelectedNodeIds(currentSelection => {
      const nextSelection = new Set(currentSelection);
      if (isSelected) {
        nextSelection.add(nodeId);
      } else {
        nextSelection.delete(nodeId);
      }
      return nextSelection;
    });
  };

  const handleTogglePageSelection = (isSelected: boolean): void => {
    if (isSelectionDisabled) {
      return;
    }
    activeDriveDrag.current = null;
    clearPermanentDeleteRejection();
    setSelectedNodeIds(currentSelection => {
      const nextSelection = new Set(currentSelection);
      for (const node of nodes) {
        if (isSelected) {
          nextSelection.add(node.id);
        } else {
          nextSelection.delete(node.id);
        }
      }
      return nextSelection;
    });
  };

  const isCurrentPermanentDeleteScope = (scopeKey: string, path: string): boolean => {
    return isInRecycleBin() && getCellsFilesPath() === path && selectionScopeKeyRef.current === scopeKey;
  };

  const handleRestoreSelection = (nodeIds: string[], scopeKey: string): void => {
    if (isSelectionDisabled || !hasSameSelection(selectedNodeIdsRef.current, nodeIds)) {
      return;
    }

    const selectedIdSet = new Set(nodeIds);
    const currentSelectedNodes = nodesRef.current.filter(node => {
      return selectedIdSet.has(node.id);
    });
    const currentResolution = resolveRestoreTargets({selectedNodes: currentSelectedNodes});
    if (
      currentSelectedNodes.length !== nodeIds.length ||
      !canPerformCurrentDriveActionRef.current(CELLS_ACTION.RESTORE) ||
      !currentResolution.canRestore
    ) {
      return;
    }

    const status = restoreStatusReporter.start(
      currentSelectedNodes.map(node => {
        return {id: node.id, name: node.name, isFolder: node.type === CellNodeType.FOLDER};
      }),
    );
    fireAndForgetInvoker.fireAndForget(async () => {
      await bulkRestore.restore(currentResolution.targets, scopeKey, status);
    });
  };

  const handlePermanentDelete = async (nodeIds: string[], scopeKey: string, path: string): Promise<void> => {
    if (isSelectionDisabled || !isCurrentPermanentDeleteScope(scopeKey, path)) {
      return;
    }
    if (!hasSameSelection(selectedNodeIdsRef.current, nodeIds)) {
      return;
    }

    const selectedIdSet = new Set(nodeIds);
    const currentSelectedNodes = nodesRef.current.filter(node => {
      return selectedIdSet.has(node.id);
    });
    if (currentSelectedNodes.length !== nodeIds.length) {
      return;
    }
    if (!canPerformCurrentDriveActionRef.current(CELLS_ACTION.DELETE)) {
      return;
    }
    if (
      currentSelectedNodes.some(node => {
        return !canPerformCellsAction({action: CELLS_ACTION.DELETE, selfUserDriveRole: node.selfUserDriveRole});
      })
    ) {
      return;
    }

    const status = permanentDeleteStatusReporter.start(
      currentSelectedNodes.map(node => {
        return {id: node.id, name: node.name, isFolder: node.type === CellNodeType.FOLDER};
      }),
    );
    await deletePermanently(nodeIds, scopeKey, path, status);
  };
  const [activeFolderDropTargetId, setActiveFolderDropTargetId] = useState<string | null>(null);
  const [activeFolderDropTargetName, setActiveFolderDropTargetName] = useState<string | null>(null);
  const labels = {
    actions: translate('cells.tableRow.actions'),
    created: translate('cells.tableRow.modified'),
    selectAllOnPage: translate('cells.selection.allItemsOnPage'),
    name: translate('cells.tableRow.name'),
    owner: translate('cells.tableRow.owner'),
    publicLink: translate('cells.tableRow.publicLink'),
    size: translate('cells.tableRow.size'),
    tags: translate('cells.tableRow.tags'),
  };
  const cellLabels = getCellsTableDataCellLabels(labels);
  const isRowSelectionEnabled =
    isSelectionEnabled &&
    !isBulkMoveOutcomeUnresolved &&
    !isBulkMoveToBinNeedsReview &&
    bulkRestore.reviewReason === null &&
    restoreReviewReason === undefined;

  const table = useReactTable({
    data: nodes,
    columns: getCellsTableColumns({
      cellsRepository,
      fireAndForgetInvoker,
      conversationQualifiedId,
      conversationName,
      labels,
      onRefresh,
      onCloseSearchView,
      getDirectionFor,
      isSortingEnabled,
      onToggleSort,
      selectedNodeIds,
      onToggleSelection: handleToggleSelection,
      onTogglePageSelection: handleTogglePageSelection,
      isPageSelected:
        nodes.length > 0 &&
        nodes.every(node => {
          return selectedNodeIds.has(node.id);
        }),
      selectionEnabled: isRowSelectionEnabled,
      selectionDisabled: isSelectionDisabled,
    }),
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const selectedNodes = nodes.filter(node => {
    return selectedNodeIds.has(node.id);
  });
  const bulkDownloadArchiveParentPath = getBulkArchiveParentPath();
  const bulkDownloadSelection = resolveBulkDownloadSelection({
    nodes: selectedNodes,
    canDownload: canPerformCurrentDriveAction(CELLS_ACTION.DOWNLOAD),
    selectedCount: selectedNodeIds.size,
    isSupportedLocation: !isInRecycleBin(),
  });
  const isBulkDownloadActive =
    bulkDownloadState.kind === 'starting' ||
    bulkDownloadState.kind === 'downloading' ||
    bulkDownloadState.kind === 'stream-consumed';
  let bulkDownloadUnavailableReason: BulkDownloadRejectionReason | null = null;
  if (selectedNodeIds.size > 0 && bulkDownloadSelection.kind === 'rejected') {
    bulkDownloadUnavailableReason = bulkDownloadSelection.reason;
  } else if (selectedNodeIds.size > 0 && bulkDownloadArchiveParentPath.trim().length === 0) {
    bulkDownloadUnavailableReason = 'selection-unavailable';
  }
  const bulkDownloadStatusMessage = (() => {
    switch (bulkDownloadState.kind) {
      case 'starting':
        return translate('cells.bulkDownload.starting');
      case 'downloading':
        return translate('cells.bulkDownload.progress', {bytes: formatBytes(bulkDownloadState.bytesReceived)});
      case 'stream-consumed':
        return translate('cells.bulkDownload.preparingBrowserDownload');
      case 'ready':
        return translate('cells.bulkDownload.ready');
      case 'failed':
        return translate('cells.bulkDownload.failed');
      case 'cancelled':
      case 'idle':
        return null;
    }
  })();
  const selectedFilesTotalSize =
    selectedNodes.length === selectedNodeIds.size ? getSelectedFilesTotalSize(selectedNodes) : Maybe.nothing();
  const restoreResolution = resolveRestoreTargets({selectedNodes});
  const isBulkRestoreBlocking =
    bulkRestore.isPending || bulkRestore.reviewReason !== null || restoreReviewReason !== undefined;
  const canRestoreSelection =
    isBulkRestoreEnabled &&
    selectedNodes.length > 0 &&
    selectedNodes.length === selectedNodeIds.size &&
    isInRecycleBin() &&
    !isBulkRestoreBlocking &&
    !isSelectionDisabled &&
    canPerformCurrentDriveAction(CELLS_ACTION.RESTORE) &&
    restoreResolution.canRestore;
  const canPermanentlyDeleteSelection =
    selectedNodes.length > 0 &&
    selectedNodes.length === selectedNodeIds.size &&
    isInRecycleBin() &&
    !isBulkRestoreBlocking &&
    !isSelectionDisabled &&
    canPerformCurrentDriveAction(CELLS_ACTION.DELETE) &&
    selectedNodes.every(node => {
      return canPerformCellsAction({action: CELLS_ACTION.DELETE, selfUserDriveRole: node.selfUserDriveRole});
    });
  const canMoveSelection =
    isSelectionEnabled &&
    selectedNodes.length > 0 &&
    selectedNodes.length === selectedNodeIds.size &&
    !isBulkMoveOutcomeUnresolved &&
    !isBulkMoveRequestPending &&
    !isBackgroundMovePending &&
    !isMoveActive &&
    !isBulkMoveToBinPending &&
    !isBulkMoveToBinNeedsReview &&
    !isInRecycleBin() &&
    canPerformCurrentDriveAction(CELLS_ACTION.MOVE) &&
    selectedNodes.every(node => {
      return canPerformCellsAction({action: CELLS_ACTION.MOVE, selfUserDriveRole: node.selfUserDriveRole});
    });
  const canMoveSelectionToBin =
    isSelectionEnabled &&
    selectionEnabled &&
    selectedNodes.length > 0 &&
    selectedNodes.length === selectedNodeIds.size &&
    !isBulkMoveOutcomeUnresolved &&
    !isBulkMoveRequestPending &&
    !isBackgroundMovePending &&
    !isMoveActive &&
    !isBulkMoveToBinPending &&
    !isBulkMoveToBinNeedsReview &&
    !isInRecycleBin() &&
    canPerformCurrentDriveAction(CELLS_ACTION.DELETE) &&
    selectedNodes.every(node => {
      return canPerformCellsAction({action: CELLS_ACTION.DELETE, selfUserDriveRole: node.selfUserDriveRole});
    });
  const tableWrapperStyles = rows.length > 0 ? [wrapperStyles, wrapperWithRowsStyles] : wrapperStyles;

  const handleBulkDownloadSelection = async (): Promise<void> => {
    const nodeIds = Array.from(selectedNodeIdsRef.current);
    if (
      nodeIds.length === 0 ||
      isSelectionDisabled ||
      !selectionEnabled ||
      !hasSameSelection(selectedNodeIdsRef.current, nodeIds) ||
      !canPerformCurrentDriveActionRef.current(CELLS_ACTION.DOWNLOAD)
    ) {
      return;
    }

    const selectedIdSet = new Set(nodeIds);
    const currentNodes = nodesRef.current.filter(node => {
      return selectedIdSet.has(node.id);
    });
    const selection = resolveBulkDownloadSelection({
      nodes: currentNodes,
      canDownload: canPerformCurrentDriveActionRef.current(CELLS_ACTION.DOWNLOAD),
      selectedCount: nodeIds.length,
      isSupportedLocation: !isInRecycleBin(),
    });
    const archiveParentPath = getBulkArchiveParentPath();
    if (selection.kind !== 'eligible' || archiveParentPath.trim().length === 0) {
      return;
    }

    const abortController = new AbortController();
    downloadAbortController.current = abortController;
    try {
      const {stream} = await bulkDownloadOperation.start({selection, archiveParentPath, abortController});
      const archive = await readArchiveBlob(stream);
      downloadBlob(archive, 'bulk-download.zip', 'application/zip');
      if (isTableMounted.current) {
        setBulkDownloadState({kind: 'ready'});
      }
    } catch (error) {
      if (isTableMounted.current) {
        setBulkDownloadState({kind: 'failed', error});
      }
    } finally {
      if (downloadAbortController.current === abortController) {
        downloadAbortController.current = null;
      }
    }
  };

  const hasLeftCapturedScope = useCallback((captured: CapturedBulkMoveToBinSelection): boolean => {
    return captured.scopeKey !== latestSelectionScopeKey.current || isInRecycleBin();
  }, []);

  const isCapturedBulkMoveToBinSelectionCurrent = useCallback(
    (captured: CapturedBulkMoveToBinSelection): boolean => {
      if (
        captured.scopeKey !== latestSelectionScopeKey.current ||
        !selectionEnabled ||
        !isSelectionEnabled ||
        isInRecycleBin() ||
        selectedNodeIds.size !== captured.nodeIds.length ||
        captured.nodeIds.some(nodeId => {
          return !selectedNodeIds.has(nodeId);
        })
      ) {
        return false;
      }

      const currentNodes = nodes.filter(node => {
        return captured.nodeIds.includes(node.id);
      });
      return (
        currentNodes.length === captured.nodeIds.length &&
        canPerformCurrentDriveAction(CELLS_ACTION.DELETE) &&
        currentNodes.every(node => {
          return canPerformCellsAction({action: CELLS_ACTION.DELETE, selfUserDriveRole: node.selfUserDriveRole});
        })
      );
    },
    [selectionEnabled, isSelectionEnabled, selectedNodeIds, nodes, canPerformCurrentDriveAction],
  );

  const resetBulkMoveToBinAfterScopeChange = useCallback((): void => {
    isBulkMoveToBinPendingRef.current = false;
    setIsBulkMoveToBinPending(false);
    setIsBulkMoveToBinNeedsReview(false);
    setIsRefreshingBulkMoveToBin(false);
    setIsBulkMoveToBinConfirmationOpen(false);
    setCapturedBulkMoveToBin(null);
    setSelectedNodeIds(new Set());
    setBulkMoveToBinReviewReason(null);
  }, []);

  const finishBulkMoveToBinOutcome = useCallback(
    async (captured: CapturedBulkMoveToBinSelection, statusId: string, statusKind: SharedDriveMoveStatusKind) => {
      if (!isTableMounted.current) {
        updateMoveStatus({id: statusId, kind: statusKind, ...captured.summary});
        return;
      }
      setIsBulkMoveToBinConfirmationOpen(false);
      setIsRefreshingBulkMoveToBin(true);

      if (hasLeftCapturedScope(captured)) {
        updateMoveStatus({id: statusId, kind: 'status-unknown', ...captured.summary});
        resetBulkMoveToBinAfterScopeChange();
        return;
      }

      let didRefresh = false;
      try {
        didRefresh = await onRefreshAfterBulkMoveToBinOutcome();
      } catch {
        didRefresh = false;
      }

      if (!isTableMounted.current) {
        updateMoveStatus({id: statusId, kind: statusKind, ...captured.summary});
        return;
      }

      if (hasLeftCapturedScope(captured)) {
        updateMoveStatus({id: statusId, kind: 'status-unknown', ...captured.summary});
        resetBulkMoveToBinAfterScopeChange();
        return;
      }

      if (didRefresh) {
        updateMoveStatus({id: statusId, kind: statusKind, ...captured.summary});
        setSelectedNodeIds(new Set());
        setCapturedBulkMoveToBin(null);
        setIsBulkMoveToBinNeedsReview(false);
        setBulkMoveToBinReviewReason(null);
      } else {
        updateMoveStatus({
          id: statusId,
          kind: statusKind === 'completed' ? 'finished-unknown' : statusKind,
          ...captured.summary,
        });
        setIsBulkMoveToBinNeedsReview(true);
        setBulkMoveToBinReviewReason(bulkMoveToBinReviewReasonByStatus[statusKind] ?? 'refresh-failed');
      }

      isBulkMoveToBinPendingRef.current = false;
      setIsBulkMoveToBinPending(false);
      setIsRefreshingBulkMoveToBin(false);
    },
    [hasLeftCapturedScope, onRefreshAfterBulkMoveToBinOutcome, resetBulkMoveToBinAfterScopeChange, updateMoveStatus],
  );

  const observeMoveToBinJobs = useCallback(
    (captured: CapturedBulkMoveToBinSelection, statusId: string, jobUuids: readonly string[]): void => {
      observeBackgroundJobs({
        actionName: 'delete',
        statusId,
        summary: captured.summary,
        jobUuids,
        onOutcome: outcome => {
          finishMove(statusId);
          if (hasLeftCapturedScope(captured) || !isTableMounted.current) {
            requestEmptyBinRefresh(currentConversationQualifiedId);
            if (isTableMounted.current) {
              resetBulkMoveToBinAfterScopeChange();
            }
          } else {
            fireAndForgetInvoker.fireAndForget(async () => {
              await finishBulkMoveToBinOutcome(captured, statusId, getBackgroundActionStatusKind(outcome));
            });
          }
        },
      });
      if (isTableMounted.current && captured.scopeKey !== latestSelectionScopeKey.current) {
        resetBulkMoveToBinAfterScopeChange();
      }
    },
    [
      currentConversationQualifiedId,
      finishBulkMoveToBinOutcome,
      finishMove,
      hasLeftCapturedScope,
      observeBackgroundJobs,
      requestEmptyBinRefresh,
      resetBulkMoveToBinAfterScopeChange,
      fireAndForgetInvoker,
    ],
  );

  const handleConfirmBulkMoveToBin = useCallback(async (): Promise<void> => {
    const captured = capturedBulkMoveToBin;
    if (captured === null || isBulkMoveToBinPendingRef.current) {
      return;
    }

    if (!isCapturedBulkMoveToBinSelectionCurrent(captured)) {
      setIsBulkMoveToBinConfirmationOpen(false);
      setCapturedBulkMoveToBin(null);
      return;
    }

    const statusId = createMoveStatusId();
    if (
      !tryStartMove({
        id: statusId,
        kind: 'processing',
        conversationQualifiedId: currentConversationQualifiedId,
        ...captured.summary,
      })
    ) {
      return;
    }
    isBulkMoveToBinPendingRef.current = true;
    setIsBulkMoveToBinPending(true);
    setIsBulkMoveToBinConfirmationOpen(false);

    try {
      const response = await cellsRepository.deleteNodes({uuids: captured.nodeIds, permanently: false});
      const jobUuids = getMoveToBinJobUuids(response);
      if (jobUuids.length > 0) {
        observeMoveToBinJobs(captured, statusId, jobUuids);
        return;
      }

      const statusKind = getImmediateMoveToBinStatusKind(response);
      finishMove(statusId);
      if (!isTableMounted.current || hasLeftCapturedScope(captured)) {
        updateMoveStatus({id: statusId, kind: statusKind, ...captured.summary});
        requestEmptyBinRefresh(currentConversationQualifiedId);
        if (isTableMounted.current) {
          resetBulkMoveToBinAfterScopeChange();
        }
        return;
      }

      await finishBulkMoveToBinOutcome(captured, statusId, statusKind);
    } catch {
      finishMove(statusId);
      updateMoveStatus({id: statusId, kind: 'request-failed', ...captured.summary});
      if (isTableMounted.current) {
        await finishBulkMoveToBinOutcome(captured, statusId, 'request-failed');
      }
    }
  }, [
    capturedBulkMoveToBin,
    currentConversationQualifiedId,
    isCapturedBulkMoveToBinSelectionCurrent,
    createMoveStatusId,
    tryStartMove,
    finishMove,
    updateMoveStatus,
    cellsRepository,
    hasLeftCapturedScope,
    observeMoveToBinJobs,
    requestEmptyBinRefresh,
    resetBulkMoveToBinAfterScopeChange,
    finishBulkMoveToBinOutcome,
  ]);

  const handleRefreshBulkMoveToBinOutcome = useCallback(async (): Promise<void> => {
    if (capturedBulkMoveToBin === null || isRefreshingBulkMoveToBin || isBulkMoveToBinPendingRef.current) {
      return;
    }

    setIsRefreshingBulkMoveToBin(true);
    let didRefresh = false;
    try {
      didRefresh = await onRefreshAfterBulkMoveToBinOutcome();
    } catch {
      didRefresh = false;
    }

    if (hasLeftCapturedScope(capturedBulkMoveToBin)) {
      resetBulkMoveToBinAfterScopeChange();
      return;
    }

    if (didRefresh) {
      setSelectedNodeIds(new Set());
      setCapturedBulkMoveToBin(null);
      setIsBulkMoveToBinNeedsReview(false);
      setBulkMoveToBinReviewReason(null);
    } else {
      setBulkMoveToBinReviewReason(reason => {
        if (reason === 'request-failed' || reason === 'partial' || reason === 'job-failed') {
          return reason;
        }
        return 'refresh-failed';
      });
    }
    setIsRefreshingBulkMoveToBin(false);
  }, [
    capturedBulkMoveToBin,
    hasLeftCapturedScope,
    isRefreshingBulkMoveToBin,
    onRefreshAfterBulkMoveToBinOutcome,
    resetBulkMoveToBinAfterScopeChange,
  ]);

  useEffect(() => {
    return () => {
      return onFolderDropTargetChange?.(null);
    };
  }, [onFolderDropTargetChange]);

  useEffect(() => {
    setActiveFolderDropTargetId(null);
    setActiveFolderDropTargetName(null);
  }, [folderDropResetKey]);

  const getDriveDragNodesForEvent = (destination: CellNode, event: DragEvent<HTMLElement>): CellNode[] | null => {
    return getDriveDragNodes({
      activeDrag: activeDriveDrag.current,
      dataTransferTypes: Array.from(event.dataTransfer.types),
      selectedNodeIds: selectedNodeIdsRef.current,
      selectionScopeKey: selectionScopeKeyRef.current,
      canMoveSelection,
      destination,
      nodes,
      conversationQualifiedId,
    });
  };

  const setActiveFolderDropTarget = (node: CellNode | null, isFileUpload = true): void => {
    setActiveFolderDropTargetId(node?.id ?? null);
    setActiveFolderDropTargetName(isFileUpload ? (node?.name ?? null) : null);
    if (isFileUpload) {
      onFolderDropTargetChange?.(node?.name ?? null);
    }
  };

  const handleDriveDrop = async (destination: CellNode, event: DragEvent<HTMLTableRowElement>): Promise<void> => {
    const selected = getDriveDragNodesForEvent(destination, event);
    activeDriveDrag.current = null;
    setActiveFolderDropTarget(null, false);
    if (selected === null || isDropMoveSubmitting.current || isMoveActive) {
      return;
    }

    isDropMoveSubmitting.current = true;
    const summary: SharedDriveMoveSummary = {
      action: 'move',
      items: selected.map(node => {
        return {id: node.id, name: node.name, isFolder: node.type === CellNodeType.FOLDER};
      }),
      destinationPath: normalizeCellsPath(destination.path, conversationQualifiedId),
    };
    const moveStatusId = handleBulkMoveStart(summary);
    if (maybe.isNothing(moveStatusId)) {
      isDropMoveSubmitting.current = false;
      return;
    }
    try {
      const response = await cellsRepository.moveNodes({
        currentPaths: selected.map(node => {
          return node.path;
        }),
        targetPath: getCellsApiPath({conversationQualifiedId, currentPath: summary.destinationPath}),
      });
      handleBulkMoveResult(response, moveStatusId.value);
    } catch {
      handleBulkMoveRequestError(moveStatusId.value);
    } finally {
      isDropMoveSubmitting.current = false;
    }
  };

  type GetFolderDropHandlersResult =
    | {onDragEnter?: undefined; onDragOver?: undefined; onDragLeave?: undefined; onDrop?: undefined}
    | {
        onDragEnter: (event: DragEvent<HTMLTableRowElement>) => void;
        onDragOver: (event: DragEvent<HTMLTableRowElement>) => void;
        onDragLeave: (event: DragEvent<HTMLTableRowElement>) => void;
        onDrop: (event: DragEvent<HTMLTableRowElement>) => void;
      };
  const getFolderDropHandlers = (node: CellNode): GetFolderDropHandlersResult => {
    if (node.type !== CellNodeType.FOLDER || (onDropFilesToFolder === undefined && !canMoveSelection)) {
      return {};
    }

    return {
      onDragEnter: (event: DragEvent<HTMLTableRowElement>): void => {
        if (!dragEventContainsFiles(event)) {
          if (getDriveDragNodesForEvent(node, event) !== null) {
            preventDefaultFileDrop(event);
            setActiveFolderDropTarget(node, false);
          }
          return;
        }
        if (onDropFilesToFolder === undefined) {
          return;
        }

        preventDefaultFileDrop(event);
        setActiveFolderDropTarget(node);
      },
      onDragOver: (event: DragEvent<HTMLTableRowElement>): void => {
        if (!dragEventContainsFiles(event)) {
          const isValidTarget = getDriveDragNodesForEvent(node, event) !== null;
          event.dataTransfer.dropEffect = isValidTarget ? 'move' : 'none';
          if (isValidTarget) {
            preventDefaultFileDrop(event);
            setActiveFolderDropTarget(node, false);
          } else if (activeFolderDropTargetId === node.id) {
            setActiveFolderDropTarget(null, false);
          }
          return;
        }
        if (onDropFilesToFolder === undefined) {
          return;
        }

        preventDefaultFileDrop(event);
        event.dataTransfer.dropEffect = 'copy';
        setActiveFolderDropTarget(node);
      },
      onDragLeave: (event: DragEvent<HTMLTableRowElement>): void => {
        if (!dragEventContainsFiles(event) && activeDriveDrag.current === null) {
          return;
        }

        preventDefaultFileDrop(event);
        const nextTarget = event.relatedTarget;
        if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) {
          return;
        }

        setActiveFolderDropTarget(null, dragEventContainsFiles(event));
      },
      onDrop: (event: DragEvent<HTMLTableRowElement>): void => {
        if (!dragEventContainsFiles(event)) {
          if (activeDriveDrag.current !== null) {
            preventDefaultFileDrop(event);
            fireAndForgetInvoker.fireAndForget(async () => {
              await handleDriveDrop(node, event);
            });
          }
          return;
        }
        if (onDropFilesToFolder === undefined) {
          return;
        }

        preventDefaultFileDrop(event);
        setActiveFolderDropTarget(null);
        fireAndForgetInvoker.fireAndForget(async () => {
          await getSharedDriveDroppedFiles(event.dataTransfer).then(result => {
            if (result.isErr) {
              onDropReadError();
              return;
            }

            onDropFilesToFolder(result.value, node.path);
          });
        });
      },
    };
  };

  const moveOutcomeMessage = moveState.kind === 'needs-review' ? translate(moveStatusMessageKey[moveState.reason]) : '';
  const bulkMoveToBinReviewMessageKey =
    bulkMoveToBinReviewReason === null
      ? null
      : (
          {
            'request-failed': 'cells.bulkMoveToBin.requestFailed',
            partial: 'cells.bulkMoveToBin.partial',
            'job-failed': 'cells.bulkMoveToBin.jobFailed',
            'status-unknown': 'cells.bulkMoveToBin.statusUnknown',
            'refresh-failed': 'cells.bulkMoveToBin.refreshFailed',
          } as const
        )[bulkMoveToBinReviewReason];

  return (
    <CellsFilePreviewModalProvider>
      <div css={tableWrapperStyles}>
        {isSelectionEnabled &&
          !isBulkMoveOutcomeUnresolved &&
          !isBulkMoveToBinNeedsReview &&
          selectionBarAnchor !== null &&
          createPortal(
            <div css={selectionBarContainerStyles}>
              {selectedNodeIds.size > 0 && (
                <div css={selectionBarStyles} role="status" aria-live="polite">
                  <button
                    css={clearSelectionButtonStyles}
                    type="button"
                    aria-label={translate('cells.selection.clear')}
                    disabled={isSelectionDisabled}
                    onClick={() => {
                      return setSelectedNodeIds(new Set());
                    }}
                  >
                    <CloseIcon aria-hidden="true" />
                  </button>
                  <span css={selectionCountStyles}>
                    {translate('cells.selection.selectedCount', {count: selectedNodeIds.size})}
                  </span>
                  {maybe.isJust(selectedFilesTotalSize) && (
                    <span css={selectionSizeStyles}>{formatBytes(selectedFilesTotalSize.value)}</span>
                  )}
                  <div css={selectionActionsStyles}>
                    <button
                      css={bulkActionButtonStyles}
                      type="button"
                      disabled={
                        isSelectionDisabled || isBulkDownloadActive || bulkDownloadSelection.kind !== 'eligible'
                      }
                      aria-describedby={bulkDownloadUnavailableReason === null ? undefined : bulkDownloadDescriptionId}
                      onClick={() => {
                        void handleBulkDownloadSelection();
                      }}
                    >
                      {translate('cells.bulkDownload.button')}
                    </button>
                    {canPermanentlyDeleteSelection && (
                      <button
                        css={bulkActionButtonStyles}
                        type="button"
                        aria-haspopup="dialog"
                        disabled={isPermanentDeletePending}
                        onClick={() => {
                          const nodeIds = selectedNodes.map(node => {
                            return node.id;
                          });
                          const path = getCellsFilesPath();
                          const descriptionKey =
                            nodeIds.length === 1
                              ? 'cells.bulkDelete.confirmation.single'
                              : 'cells.bulkDelete.confirmation.multiple';
                          PrimaryModal.show(
                            PrimaryModal.type.CONFIRM,
                            {
                              primaryAction: {
                                action: () => {
                                  fireAndForgetInvoker.fireAndForget(async () => {
                                    await handlePermanentDelete(nodeIds, selectionScopeKey, path);
                                  });
                                },
                                isDestructive: true,
                                text: translate('cells.deletePermanentlyModal.button'),
                              },
                              text: {
                                message: translate(descriptionKey, {count: nodeIds.length}),
                                title: translate('cells.deletePermanentlyModal.headline'),
                              },
                            },
                            permanentDeleteModalId,
                            translate,
                          );
                        }}
                      >
                        {translate('cells.options.deletePermanently')}
                      </button>
                    )}
                    {canRestoreSelection && (
                      <button
                        css={bulkActionButtonStyles}
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => {
                          const nodeIds = selectedNodes.map(node => {
                            return node.id;
                          });
                          showBulkRestoreModal({
                            selectedNodes,
                            targets: restoreResolution.targets,
                            onRestore: () => {
                              handleRestoreSelection(nodeIds, selectionScopeKey);
                            },
                            modalId: bulkRestoreModalId,
                            translate,
                          });
                        }}
                      >
                        {translate('cells.options.restore')}
                      </button>
                    )}
                    {canMoveSelection && (
                      <button
                        css={bulkActionButtonStyles}
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => {
                          return setIsBulkMovePreviewOpen(true);
                        }}
                      >
                        <ArrowIcon direction="right" aria-hidden="true" focusable="false" />
                        {translate('cells.selection.move')}
                      </button>
                    )}
                    {canMoveSelectionToBin && (
                      <button
                        css={bulkActionButtonStyles}
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => {
                          const summary: SharedDriveMoveSummary = {
                            action: 'move',
                            items: selectedNodes.map(node => {
                              return {id: node.id, name: node.name, isFolder: node.type === CellNodeType.FOLDER};
                            }),
                            destinationPath: translate('cells.bulkMoveToBin.destination'),
                          };
                          setCapturedBulkMoveToBin({
                            nodeIds: selectedNodes.map(({id}) => {
                              return id;
                            }),
                            scopeKey: selectionScopeKey,
                            summary,
                          });
                          setIsBulkMoveToBinConfirmationOpen(true);
                        }}
                      >
                        <TrashIcon width={14} height={14} aria-hidden="true" />
                        {translate('cells.selection.moveToBin')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>,
            selectionBarAnchor,
          )}
        {bulkDownloadStatusMessage !== null && selectedNodeIds.size > 0 && (
          <div css={moveOutcomeMessageStyles} role={bulkDownloadState.kind === 'failed' ? 'alert' : 'status'}>
            {bulkDownloadStatusMessage}
          </div>
        )}
        {bulkDownloadUnavailableReason !== null && bulkDownloadUnavailableReason !== 'empty' && (
          <div css={moveOutcomeMessageStyles} role="status">
            <span id={bulkDownloadDescriptionId}>
              {translate(`cells.bulkDownload.unavailable.${bulkDownloadUnavailableReason}`)}
            </span>
          </div>
        )}
        {(isBulkMovePreviewOpen || isBulkMoveRequestPending || isBackgroundMovePending) &&
          (canMoveSelection ||
            isBulkMoveOutcomeUnresolved ||
            isBulkMoveRequestPending ||
            isBackgroundMovePending ||
            isBackgroundMoveError ||
            isBackgroundMoveStatusUnknown) && (
            <CellsBulkMovePreviewModal
              isOpen={isBulkMovePreviewOpen}
              onClose={() => {
                return setIsBulkMovePreviewOpen(false);
              }}
              selectedNodes={selectedNodes}
              cellsRepository={cellsRepository}
              conversationQualifiedId={conversationQualifiedId}
              conversationName={conversationName}
              isMoveOutcomeUnresolved={isBulkMoveOutcomeUnresolved}
              isMoveRequestPending={isBulkMoveRequestPending}
              onMoveStart={handleBulkMoveStart}
              onMoveResult={handleBulkMoveResult}
              onMoveError={handleBulkMoveRequestError}
              isBackgroundMovePending={isBackgroundMovePending}
              isBackgroundMoveError={isBackgroundMoveError}
              isBackgroundMoveRetryBlocked={isBackgroundMoveRetryBlocked}
              isBackgroundMoveStatusUnknown={isBackgroundMoveStatusUnknown}
            />
          )}
        <CellsBulkMoveToBinConfirmationModal
          isOpen={isBulkMoveToBinConfirmationOpen}
          selectedRootCount={capturedBulkMoveToBin?.nodeIds.length ?? 0}
          isSubmitting={isBulkMoveToBinPending}
          onClose={() => {
            if (!isBulkMoveToBinPending) {
              setIsBulkMoveToBinConfirmationOpen(false);
              setCapturedBulkMoveToBin(null);
            }
          }}
          onConfirm={() => {
            fireAndForgetInvoker.fireAndForget(async () => {
              await handleConfirmBulkMoveToBin();
            });
          }}
        />
        {isBulkMoveToBinPending && !isBulkMoveToBinConfirmationOpen && capturedBulkMoveToBin !== null && (
          <div css={moveOutcomeMessageStyles} role="status" aria-live="polite">
            {translate('cells.bulkMoveToBin.moving', {count: capturedBulkMoveToBin.nodeIds.length})}
          </div>
        )}
        {isBulkMoveToBinNeedsReview && bulkMoveToBinReviewMessageKey !== null && (
          <div css={moveOutcomeMessageStyles} role="alert">
            <span>{translate(bulkMoveToBinReviewMessageKey)}</span>
            <Button
              variant={ButtonVariant.SECONDARY}
              type="button"
              onClick={() => {
                fireAndForgetInvoker.fireAndForget(async () => {
                  await handleRefreshBulkMoveToBinOutcome();
                });
              }}
              disabled={isRefreshingBulkMoveToBin}
            >
              {translate('cells.bulkMoveToBin.refresh')}
            </Button>
          </div>
        )}
        {activeFolderDropTargetName !== null && (
          <div css={folderDropOverlayStyles} role="status">
            <UploadIcon width={24} height={24} aria-hidden="true" />
            <p css={folderDropOverlayTitleStyles}>{translate('sharedDriveDropOverlayTitle')}</p>
            <p css={folderDropOverlayDescriptionStyles}>
              {translate('sharedDriveDropFolderOverlayDescription')}{' '}
              <span css={folderDropOverlayFolderNameStyles} title={activeFolderDropTargetName}>
                {activeFolderDropTargetName}
              </span>
            </p>
          </div>
        )}
        {isBulkMoveOutcomeUnresolved && (
          <div css={moveOutcomeMessageStyles}>
            <span>
              {moveOutcomeMessage}
              {didBulkMoveOutcomeRefreshFail && (
                <span role="alert">{translate('cells.newItemMenuModalForm.genericError')}</span>
              )}
            </span>
            <Button
              variant={ButtonVariant.SECONDARY}
              type="button"
              onClick={() => {
                fireAndForgetInvoker.fireAndForget(async () => {
                  await handleRefreshAfterBulkMoveOutcome();
                });
              }}
              disabled={isRefreshingBulkMoveOutcome}
            >
              {translate('cells.bulkMove.refreshDrive')}
            </Button>
            {isBackgroundMoveStatusUnknown && backgroundMoveJobUuids.length > 0 && (
              <Button
                variant={ButtonVariant.SECONDARY}
                type="button"
                onClick={handleRetryBackgroundMoveStatus}
                disabled={isBackgroundMovePending}
              >
                {translate('cells.bulkMove.checkStatus')}
              </Button>
            )}
          </div>
        )}
        <table css={tableStyles}>
          <thead>
            {table.getHeaderGroups().map(headerGroup => {
              return (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map(header => {
                    return (
                      <CellsTableHeaderCell
                        key={header.id}
                        header={header}
                        getDirectionFor={getDirectionFor}
                        isSortingEnabled={isSortingEnabled}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map(row => {
                const node = row.original;
                const rowStyles = [
                  tableCellRow,
                  ...(isSelectionEnabled && selectedNodeIds.has(node.id) ? [selectedTableCellRowStyles] : []),
                  ...(activeFolderDropTargetId === node.id ? [folderDropTargetRowStyles] : []),
                ];

                return (
                  <tr
                    key={row.id}
                    css={rowStyles}
                    data-folder-drop-active={activeFolderDropTargetId === node.id || undefined}
                    aria-selected={isSelectionEnabled && selectedNodeIds.has(node.id)}
                    data-uie-name="cells-table-row"
                    onClickCapture={event => {
                      if (isSelectionDisabled || !isRowSelectionEnabled || (!event.metaKey && !event.ctrlKey)) {
                        return;
                      }

                      const target = event.target;
                      if (!(target instanceof Element)) {
                        return;
                      }
                      const control = target.closest('button, a, input, label, select, textarea');
                      if (control !== null && control.closest('td')?.getAttribute('data-cell') !== labels.name) {
                        return;
                      }

                      event.preventDefault();
                      event.stopPropagation();
                      handleToggleSelection(node.id, !selectedNodeIds.has(node.id));
                    }}
                    draggable={canMoveSelection && selectedNodeIds.has(node.id)}
                    onDragStart={event => {
                      if (!canMoveSelection || !selectedNodeIds.has(node.id)) {
                        event.preventDefault();
                        return;
                      }
                      activeDriveDrag.current = {
                        nodeIds: selectedNodes.map(({id}) => {
                          return id;
                        }),
                        scopeKey: selectionScopeKey,
                      };
                      event.dataTransfer.setData(INTERNAL_DRIVE_DRAG_TYPE, 'move');
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      activeDriveDrag.current = null;
                      setActiveFolderDropTarget(null, false);
                    }}
                    {...getFolderDropHandlers(node)}
                  >
                    {row.getVisibleCells().map(cell => {
                      return (
                        <td
                          key={cell.id}
                          css={cell.column.id === 'id' ? tableActionsCellStyles : tableCellStyles}
                          data-cell={cellLabels[cell.column.id]}
                          style={{
                            width: cell.column.id == 'name' ? undefined : cell.column.getSize(),
                          }}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
        <CellsFilePreviewModal sourceConversation={conversation} />
      </div>
    </CellsFilePreviewModalProvider>
  );
};
