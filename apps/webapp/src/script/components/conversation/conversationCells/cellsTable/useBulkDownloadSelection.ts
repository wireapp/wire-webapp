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

import {useEffect, useRef, useState} from 'react';

import {Maybe, task} from 'true-myth';

import {
  createBulkDownloadOperation,
  resolveBulkDownloadSelection,
  type BulkDownloadNode,
  type BulkDownloadOperationState,
  type BulkDownloadRejectionReason,
  type BulkDownloadSelection,
} from './bulkDownloadOperation';

import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import {sanitizeFilename} from '../../../../util/util';
import {getCellsFilesPath} from '../common/getCellsFilesPath/getCellsFilesPath';
import type {SharedDriveDownloadStatus} from '../sharedDriveDownloadStatus';
import {useSharedDriveUploadStatus} from '../sharedDriveUploadStatusContext';

const getArchiveParentPath = (): string => {
  const currentPath = getCellsFilesPath();
  return currentPath.trim().length > 0 ? currentPath : 'wire-cells-web';
};

const readArchiveBlob = async (stream: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<Blob> => {
  const reader = stream.getReader();
  const chunks: ArrayBuffer[] = [];
  const cancel = async (): Promise<void> => {
    // Aborting HTTP alone does not guarantee that a pending stream read settles.
    await task.tryOrElse(
      error => {
        return error;
      },
      () => {
        return reader.cancel();
      },
    );
  };
  signal.addEventListener('abort', cancel, {once: true});
  if (signal.aborted) {
    await cancel();
  }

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
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }

  return new Blob(chunks, {type: 'application/zip'});
};

type BulkDownloadViewState = BulkDownloadOperationState | {readonly kind: 'ready'};

const getUnavailableReason = (
  selection: BulkDownloadSelection,
  selectedCount: number,
): Exclude<BulkDownloadRejectionReason, 'empty'> | null => {
  if (selectedCount === 0 || selection.kind === 'eligible' || selection.reason === 'empty') {
    return null;
  }
  return selection.reason;
};

const getStatusMessage = (
  state: BulkDownloadViewState,
  translate: Translate,
  formatBytes: (bytes: number) => string,
): string | null => {
  switch (state.kind) {
    case 'starting':
      return translate('cells.bulkDownload.starting');
    case 'downloading':
      return translate('cells.bulkDownload.progress', {bytes: formatBytes(state.bytesReceived)});
    case 'stream-consumed':
      return translate('cells.bulkDownload.preparingBrowserDownload');
    case 'failed':
      return translate('cells.bulkDownload.failed');
    case 'ready':
    case 'cancelled':
    case 'idle':
      return null;
  }
};

interface UseBulkDownloadSelectionOptions {
  readonly cellsRepository: CellsRepository;
  readonly conversationKey: string;
  readonly conversationName: string;
  readonly onDownloaded: () => void;
  readonly selectedNodes: readonly BulkDownloadNode[];
  readonly selectedCount: number;
  readonly canDownload: boolean;
  readonly isSupportedLocation: boolean;
  readonly isSelectionEnabled: boolean;
  readonly isSelectionDisabled: boolean;
  readonly translate: Translate;
  readonly formatBytes: (bytes: number) => string;
  readonly downloadBlob: (blob: Blob, filename: string, mimeType?: string) => number;
}

interface BulkDownloadSelectionControls {
  readonly unavailableReason: Exclude<BulkDownloadRejectionReason, 'empty'> | null;
  readonly isVisible: boolean;
  readonly isDisabled: boolean;
  readonly statusMessage: string | null;
  readonly isFailure: boolean;
  readonly isActive: boolean;
  readonly announcement: string | null;
  readonly start: () => Promise<void>;
  readonly cancel: () => void;
}

export const useBulkDownloadSelection = ({
  cellsRepository,
  conversationKey,
  conversationName,
  onDownloaded,
  selectedNodes,
  selectedCount,
  canDownload,
  isSupportedLocation,
  isSelectionEnabled,
  isSelectionDisabled,
  translate,
  formatBytes,
  downloadBlob,
}: UseBulkDownloadSelectionOptions): BulkDownloadSelectionControls => {
  const {updateDownloadStatus, clearActiveDownloadStatus} = useSharedDriveUploadStatus();
  const activeDownload = useRef<Maybe<AbortController>>(Maybe.nothing());
  const [state, setState] = useState<BulkDownloadViewState>({kind: 'idle'});

  useEffect(() => {
    setState({kind: 'idle'});
    return () => {
      if (activeDownload.current.isJust) {
        activeDownload.current.value.abort();
        activeDownload.current = Maybe.nothing();
      }
      clearActiveDownloadStatus(conversationKey);
    };
  }, [cellsRepository, clearActiveDownloadStatus, conversationKey]);

  const selection = resolveBulkDownloadSelection({nodes: selectedNodes, canDownload, selectedCount});
  const unavailableReason = getUnavailableReason(selection, selectedCount);
  const isActive = state.kind === 'starting' || state.kind === 'downloading' || state.kind === 'stream-consumed';
  const isDisabled = !isSelectionEnabled || isSelectionDisabled || isActive || selection.kind !== 'eligible';
  const selectionKey = JSON.stringify([
    selectedCount,
    selectedNodes
      .map(node => {
        return node.path;
      })
      .toSorted(),
  ]);
  useEffect(() => {
    setState(current => {
      return current.kind === 'failed' ? {kind: 'idle'} : current;
    });
  }, [selectionKey]);
  const isFailure = state.kind === 'failed';
  const statusMessage = getStatusMessage(state, translate, formatBytes);

  const cancel = (): void => {
    if (activeDownload.current.isNothing) {
      return;
    }
    const abortController = activeDownload.current.value;
    activeDownload.current = Maybe.nothing();
    abortController.abort();
    setState({kind: 'cancelled'});
    clearActiveDownloadStatus(conversationKey);
  };

  const start = async (): Promise<void> => {
    if (activeDownload.current.isJust || !isSupportedLocation || isDisabled || selection.kind !== 'eligible') {
      return;
    }

    const abortController = new AbortController();
    activeDownload.current = Maybe.just(abortController);
    const operation = createBulkDownloadOperation(request => {
      return cellsRepository.downloadSelectionArchive(request);
    });
    const archiveName = sanitizeFilename(conversationName).replaceAll(/[<>"/\\|?*]/g, '-');
    const fileName = `${archiveName.length > 0 ? archiveName : translate('cells.bulkDownload.button')}.zip`;
    let bytesReceived = 0;
    const cancelOperation = (): void => {
      if (activeDownload.current.isJust && activeDownload.current.value === abortController) {
        cancel();
      }
    };
    const publishStatus = (kind: SharedDriveDownloadStatus['kind']): void => {
      updateDownloadStatus({
        conversationQualifiedId: conversationKey,
        fileName,
        kind,
        bytesReceived,
        onCancel: cancelOperation,
      });
    };
    const unsubscribe = operation.subscribe(nextState => {
      if (!abortController.signal.aborted) {
        setState(nextState);
        switch (nextState.kind) {
          case 'starting':
          case 'failed':
            publishStatus(nextState.kind);
            break;
          case 'downloading':
          case 'stream-consumed':
            bytesReceived = nextState.bytesReceived;
            publishStatus(nextState.kind === 'downloading' ? 'downloading' : 'preparing');
            break;
        }
      }
    });
    try {
      const {stream} = await operation.start({
        selection,
        archiveParentPath: getArchiveParentPath(),
        abortController,
      });
      if (abortController.signal.aborted) {
        await stream.cancel();
        return;
      }

      const archive = await readArchiveBlob(stream, abortController.signal);
      if (abortController.signal.aborted) {
        return;
      }
      downloadBlob(archive, fileName, 'application/zip');
      publishStatus('completed');
      setState({kind: 'ready'});
      onDownloaded();
    } catch (error) {
      if (!abortController.signal.aborted) {
        setState({kind: 'failed', error});
        publishStatus('failed');
      }
    } finally {
      unsubscribe();
      if (activeDownload.current.isJust && activeDownload.current.value === abortController) {
        activeDownload.current = Maybe.nothing();
      }
    }
  };

  return {
    unavailableReason,
    isVisible: isSupportedLocation && isSelectionEnabled,
    isDisabled,
    statusMessage,
    isFailure,
    get isActive() {
      return activeDownload.current.isJust;
    },
    announcement: state.kind === 'downloading' ? translate('cells.bulkDownload.starting') : statusMessage,
    start,
    cancel,
  };
};
