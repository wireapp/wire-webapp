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

import {useCallback, useEffect, useState, type FunctionComponent} from 'react';

import {isNull} from '@sindresorhus/is';
import {Maybe, maybe} from 'true-myth';

import {getBulkActionStatusCopy} from './bulkActionStatusCopy';
import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {
  getRepresentativeSharedDriveUploadStatus,
  getSharedDriveUploadAggregateKind,
  getSharedDriveUploadDisplayStatuses,
  getSharedDriveUploadStatuses,
  type SharedDriveUploadStatus,
  type SharedDriveUploadStatusKind,
  type DismissedUpload,
} from './sharedDriveUploadStatus';
import {useSharedDriveUploadStatus} from './sharedDriveUploadStatusContext';
import {SharedDriveUploadStatusPopup} from './sharedDriveUploadStatusPopup';

import {useApplicationContext} from '../../../page/rootProvider';
import type {Translate} from '../../../util/localizerUtil';
import {formatBytes} from '../../../util/util';

interface SharedDriveUploadStatusPopupHostProps {
  readonly controller: SharedDriveUploadController;
  readonly conversationQualifiedId: string;
  readonly isEnabled: boolean;
  readonly isFileTabActive: boolean;
}

const getRowStatusLabel = (
  row: SharedDriveUploadStatus,
  translate: Translate,
  statusLabelKey: Record<SharedDriveUploadStatusKind, Parameters<Translate>[0]>,
): string => {
  if (row.isFolder) {
    if (row.kind === 'failed') {
      return translate('cells.uploadStatus.failedFiles', {failed: row.failedFileCount, total: row.fileCount});
    }
    if (row.kind === 'uploaded') {
      return translate('cells.uploadStatus.uploadedFiles', {count: row.fileCount});
    }
    if (row.kind === 'queued') {
      return translate('cells.uploadStatus.queuedFiles', {count: row.fileCount});
    }
    return translate('cells.uploadStatus.uploadingFiles', {
      uploaded: row.uploadedFileCount,
      total: row.fileCount,
    });
  }

  if (row.kind === 'failed') {
    return translate(statusLabelKey.failed);
  }

  return translate(statusLabelKey[row.kind], {size: formatBytes(row.fileSize)});
};

export const SharedDriveUploadStatusPopupHost: FunctionComponent<SharedDriveUploadStatusPopupHostProps> = ({
  controller,
  conversationQualifiedId,
  isEnabled,
  isFileTabActive,
}: SharedDriveUploadStatusPopupHostProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const {
    dismissedUpload: contextDismissedUpload,
    dismissUpload: onDismissUpload,
    getDownloadStatus,
    dismissDownloadStatus,
    getMoveStatus,
    dismissMoveStatus,
    isProvided,
  } = useSharedDriveUploadStatus();
  const readStatuses = useCallback(() => {
    return getSharedDriveUploadStatuses(controller, conversationQualifiedId);
  }, [controller, conversationQualifiedId]);
  const [uploadSnapshot, setUploadSnapshot] = useState(() => {
    return {conversationQualifiedId, uploads: readStatuses()};
  });
  const [isExpanded, setIsExpanded] = useState(false);
  const [isMoveExpanded, setIsMoveExpanded] = useState(true);
  const [isDownloadExpanded, setIsDownloadExpanded] = useState(true);
  const [cancellingUploadIds, setCancellingUploadIds] = useState<ReadonlySet<string>>(() => {
    return new Set();
  });
  const [retryingUploadIds, setRetryingUploadIds] = useState<ReadonlySet<string>>(() => {
    return new Set();
  });
  const [dismissedRowIds, setDismissedRowIds] = useState<ReadonlySet<string>>(() => {
    return new Set();
  });
  const [localDismissedUpload, setLocalDismissedUpload] = useState<Maybe<DismissedUpload>>(Maybe.nothing());
  const dismissedUpload = isProvided ? contextDismissedUpload : localDismissedUpload;
  const dismissUpload = useCallback(
    (upload: DismissedUpload) => {
      setLocalDismissedUpload(Maybe.just(upload));
      onDismissUpload(upload);
      controller.dismiss?.(upload.conversationQualifiedId, upload.uploadId);
    },
    [controller, onDismissUpload],
  );
  const rawUploads =
    uploadSnapshot.conversationQualifiedId === conversationQualifiedId ? uploadSnapshot.uploads : readStatuses();
  const uploads = getSharedDriveUploadDisplayStatuses(rawUploads);
  const visibleUploads = uploads.filter(({uploadId}) => {
    return !dismissedRowIds.has(uploadId);
  });
  const aggregateKind = getSharedDriveUploadAggregateKind(visibleUploads);
  const representativeUpload = !isNull(aggregateKind)
    ? getRepresentativeSharedDriveUploadStatus(visibleUploads, aggregateKind)
    : null;
  const canDismissUploadStatus =
    visibleUploads.length > 0 &&
    visibleUploads.every(({kind}) => {
      return kind === 'uploaded';
    });
  const isUploadDismissed =
    (maybe.isJust(dismissedUpload) &&
      dismissedUpload.value.conversationQualifiedId === conversationQualifiedId &&
      representativeUpload?.uploadId === dismissedUpload.value.uploadId) ||
    (!isNull(representativeUpload) &&
      controller.isDismissed?.(conversationQualifiedId, representativeUpload.uploadId) === true);

  const isCancelling = useCallback(
    (uploadId: string): boolean => {
      const row = visibleUploads.find(upload => {
        return upload.uploadId === uploadId;
      });
      return (
        row?.cancellableUploadIds.some(childUploadId => {
          return cancellingUploadIds.has(childUploadId);
        }) ?? false
      );
    },
    [cancellingUploadIds, visibleUploads],
  );
  const cancellableUploadIds = useCallback(
    (uploadId: string): readonly string[] => {
      return (
        visibleUploads.find(upload => {
          return upload.uploadId === uploadId;
        })?.cancellableUploadIds ?? []
      );
    },
    [visibleUploads],
  );
  const retryableUploads = useCallback(
    (uploadId: string) => {
      return (
        visibleUploads.find(upload => {
          return upload.uploadId === uploadId;
        })?.retryableUploads ?? []
      );
    },
    [visibleUploads],
  );
  const cancelUploadIds = useCallback(
    (uploadIds: readonly string[]): void => {
      const pendingIds = uploadIds
        .flatMap(uploadId => {
          return cancellableUploadIds(uploadId);
        })
        .filter(uploadId => {
          return !cancellingUploadIds.has(uploadId);
        });
      if (pendingIds.length === 0) {
        return;
      }

      setCancellingUploadIds(current => {
        return new Set([...current, ...pendingIds]);
      });
      const finishCancellation = (uploadId: string): void => {
        return setCancellingUploadIds(current => {
          const next = new Set(current);
          next.delete(uploadId);
          return next;
        });
      };
      pendingIds.forEach(uploadId => {
        fireAndForgetInvoker.fireAndForget(() => {
          return Promise.resolve()
            .then(() => {
              return controller.cancel(uploadId);
            })
            .then(
              () => {
                return finishCancellation(uploadId);
              },
              () => {
                return finishCancellation(uploadId);
              },
            );
        });
      });
    },
    [cancellableUploadIds, cancellingUploadIds, controller, fireAndForgetInvoker],
  );
  const cancelAllUploads = useCallback((): void => {
    return cancelUploadIds(
      visibleUploads.map(({uploadId}) => {
        return uploadId;
      }),
    );
  }, [cancelUploadIds, visibleUploads]);
  const cancelUpload = useCallback(
    (uploadId: string): void => {
      return cancelUploadIds([uploadId]);
    },
    [cancelUploadIds],
  );

  const dismissRow = useCallback((uploadId: string): void => {
    setDismissedRowIds(current => {
      return new Set([...current, uploadId]);
    });
  }, []);

  const retryUpload = useCallback(
    (uploadId: string): void => {
      const uploadsToRetry = retryableUploads(uploadId);
      if (
        uploadsToRetry.some(upload => {
          return retryingUploadIds.has(upload.uploadId);
        })
      ) {
        return;
      }

      setRetryingUploadIds(current => {
        return new Set([
          ...current,
          ...uploadsToRetry.map(upload => {
            return upload.uploadId;
          }),
        ]);
      });
      const finishRetry = (id: string): void => {
        return setRetryingUploadIds(current => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      };
      uploadsToRetry.forEach(upload => {
        const retry = upload.action === 'publish' ? controller.retryPublish : controller.retryUpload;
        fireAndForgetInvoker.fireAndForget(() => {
          return retry(upload.uploadId).then(
            () => {
              return finishRetry(upload.uploadId);
            },
            () => {
              return finishRetry(upload.uploadId);
            },
          );
        });
      });
    },
    [controller, fireAndForgetInvoker, retryableUploads, retryingUploadIds],
  );

  useEffect(() => {
    const updateStatus = (): void => {
      return setUploadSnapshot({conversationQualifiedId, uploads: readStatuses()});
    };
    updateStatus();
    return controller.subscribe(updateStatus);
  }, [controller, conversationQualifiedId, readStatuses]);

  const downloadStatus = getDownloadStatus(conversationQualifiedId);
  if (isFileTabActive && maybe.isJust(downloadStatus)) {
    const download = downloadStatus.value;
    const statusKeys = {
      starting: 'cells.bulkDownload.starting',
      downloading: 'cells.bulkDownload.progress',
      preparing: 'cells.bulkDownload.preparingBrowserDownload',
      completed: 'cells.bulkDownload.completed',
      failed: 'cells.bulkDownload.failed',
    } as const;
    const statusLabel = translate(statusKeys[download.kind], {bytes: formatBytes(download.bytesReceived)});
    return (
      <SharedDriveUploadStatusPopup
        download={download}
        cancelLabel={translate('conversationAssetUploadCancel')}
        statusLabel={statusLabel}
        title={translate('cells.bulkDownload.button')}
        destination={translate('cells.sharedDrive.title')}
        isExpanded={isDownloadExpanded}
        toggleLabel={translate(isDownloadExpanded ? 'cells.uploadStatus.collapse' : 'cells.uploadStatus.expand')}
        onToggle={() => {
          setIsDownloadExpanded(expanded => {
            return !expanded;
          });
        }}
        dismissLabel={translate('fileCardDefaultCloseButtonLabel')}
        onDismiss={() => {
          return dismissDownloadStatus(conversationQualifiedId);
        }}
      />
    );
  }

  const moveStatus = getMoveStatus(conversationQualifiedId);
  if (isFileTabActive && maybe.isJust(moveStatus)) {
    const move = moveStatus.value;
    const copy = getBulkActionStatusCopy(move.action);
    const statusMessageKey =
      move.kind === 'processing' || move.kind === 'completed' ? undefined : copy.messageKey[move.kind];
    return (
      <SharedDriveUploadStatusPopup
        move={move}
        title={translate(copy.titleKey[move.kind], {count: move.items.length})}
        statusLabel={translate(copy.labelKey[move.kind])}
        statusMessage={statusMessageKey !== undefined ? translate(statusMessageKey) : ''}
        destination={copy.getDestination(translate, move)}
        isExpanded={isMoveExpanded}
        toggleLabel={translate(isMoveExpanded ? 'cells.uploadStatus.collapse' : 'cells.uploadStatus.expand')}
        dismissLabel={translate('fileCardDefaultCloseButtonLabel')}
        reviewLabel={translate('cells.bulkAction.refresh')}
        reviewingLabel={translate('cells.bulkAction.refreshing')}
        onReview={move.onReview}
        onToggle={() => {
          return setIsMoveExpanded(expanded => {
            return !expanded;
          });
        }}
        onDismiss={() => {
          return dismissMoveStatus(move.id);
        }}
      />
    );
  }

  if (!isEnabled || !isFileTabActive || isNull(representativeUpload) || isUploadDismissed || isNull(aggregateKind)) {
    return null;
  }

  const titleKey = {
    queued: 'cells.uploadStatus.queued',
    uploading: 'cells.uploadStatus.uploading',
    uploaded: 'cells.uploadStatus.uploaded',
    failed: 'cells.uploadStatus.failed',
  } as const;
  const aggregateTitleKey = {
    queued: 'cells.uploadStatus.queuedItems',
    uploading: 'cells.uploadStatus.uploadingItems',
    uploaded: 'cells.uploadStatus.uploadedItems',
    failed: 'cells.uploadStatus.failedItems',
  } as const;
  const statusLabelKey = {
    queued: 'cells.uploadStatus.queuedSize',
    uploading: 'cells.uploadStatus.uploadingSize',
    uploaded: 'cells.uploadStatus.uploadedSize',
    failed: 'cells.uploadStatus.failedLabel',
  } as const;
  const displayName = representativeUpload.fileName;
  const statusLabels = new Map(
    visibleUploads.map(row => {
      return [row.uploadId, getRowStatusLabel(row, translate, statusLabelKey)];
    }),
  );
  const statusLabel = statusLabels.get(representativeUpload.uploadId) ?? '';

  return (
    <SharedDriveUploadStatusPopup
      upload={representativeUpload}
      uploads={visibleUploads}
      aggregateKind={aggregateKind}
      title={translate(
        visibleUploads.length > 1 ? aggregateTitleKey[aggregateKind] : titleKey[aggregateKind],
        visibleUploads.length > 1 ? {count: visibleUploads.length} : {name: displayName},
      )}
      statusLabel={statusLabel}
      statusLabels={statusLabels}
      destination={translate('cells.uploadStatus.destination', {destination: translate('cells.sharedDrive.title')})}
      isExpanded={isExpanded}
      toggleLabel={translate(isExpanded ? 'cells.uploadStatus.collapse' : 'cells.uploadStatus.expand')}
      cancelLabel={translate('conversationAssetUploadCancel')}
      headerCancelLabel={translate(
        visibleUploads.length > 1 ? 'cells.uploadStatus.cancelAll' : 'conversationAssetUploadCancel',
      )}
      dismissLabel={translate('fileCardDefaultCloseButtonLabel')}
      dismissAriaLabel={translate('cells.uploadStatus.closeAriaLabel')}
      canDismiss={canDismissUploadStatus}
      retryLabel={translate('conversationFilePreviewErrorRetry')}
      isCancelling={isCancelling}
      isRetrying={(uploadId: string) => {
        return retryableUploads(uploadId).some(upload => {
          return retryingUploadIds.has(upload.uploadId);
        });
      }}
      onToggle={() => {
        return setIsExpanded(expanded => {
          return !expanded;
        });
      }}
      onCancelAll={cancelAllUploads}
      onCancelUpload={cancelUpload}
      onRetry={retryUpload}
      onDismissAll={() => {
        return dismissUpload({conversationQualifiedId, uploadId: representativeUpload.uploadId});
      }}
      onDismissRow={dismissRow}
    />
  );
};
