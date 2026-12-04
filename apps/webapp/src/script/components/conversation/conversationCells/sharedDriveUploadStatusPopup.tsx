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

import type {ReactNode, FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';

import {isDownloadStatusActive, type SharedDriveDownloadStatus} from './sharedDriveDownloadStatus';
import type {SharedDriveUploadStatus, SharedDriveUploadStatusKind} from './sharedDriveUploadStatus';
import type {SharedDriveMoveStatus} from './sharedDriveUploadStatusContext';
import {
  sharedDriveUploadStatusPopupContentStyles,
  sharedDriveUploadStatusPopupDeterminateProgressStyles,
  sharedDriveUploadStatusPopupDestinationStyles,
  sharedDriveUploadStatusPopupHeaderActionsStyles,
  sharedDriveUploadStatusPopupHeaderCancelStyles,
  sharedDriveUploadStatusPopupProgressStyles,
  sharedDriveUploadStatusPopupErrorIconInnerStyles,
  sharedDriveUploadStatusPopupErrorIconStyles,
  sharedDriveUploadStatusPopupFailedRowActionsStyles,
  sharedDriveUploadStatusPopupRowActionButtonStyles,
  sharedDriveUploadStatusPopupRowActionIconStyles,
  sharedDriveUploadStatusPopupRowActionsStyles,
  sharedDriveUploadStatusPopupRowCancelStyles,
  sharedDriveUploadStatusPopupRowFileNameStyles,
  sharedDriveUploadStatusPopupRowIconStyles,
  sharedDriveUploadStatusPopupRowLeadingStyles,
  sharedDriveUploadStatusPopupRowStatusStyles,
  sharedDriveUploadStatusPopupMoveAlertStyles,
  sharedDriveUploadStatusPopupRowStyles,
  sharedDriveUploadStatusPopupRowsStyles,
  sharedDriveUploadStatusPopupRowTextStyles,
  sharedDriveUploadStatusPopupStyles,
  sharedDriveUploadStatusPopupTextStyles,
  sharedDriveUploadStatusPopupTitleStyles,
  sharedDriveUploadStatusPopupToggleIconStyles,
  sharedDriveUploadStatusPopupToggleStyles,
} from './sharedDriveUploadStatusPopup.styles';

import {AlertIcon} from '../../../uiKit/dataDisplay/icon/alertIcon';
import {ChevronIcon} from '../../../uiKit/dataDisplay/icon/chevronIcon';
import {CloseIcon} from '../../../uiKit/dataDisplay/icon/closeIcon';
import {FolderIcon} from '../../../uiKit/dataDisplay/icon/files/folderIcon';
import {ReloadIcon} from '../../../uiKit/dataDisplay/icon/reloadIcon';
import {SharedDriveUploadStatusIcon} from '../../../uiKit/dataDisplay/icon/sharedDriveUploadStatusIcon';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {IconButton, IconButtonVariant} from '../../../uiKit/inputs/iconButton/iconButton';
import {getFileExtension} from '../../../util/util';
import {FileTypeIcon} from '../common/fileTypeIcon/fileTypeIcon';

const PROGRESS_PERCENTAGE_MAX = 100;

type UploadActionState = boolean | ((uploadId: string) => boolean);

const getProgressTransform = (progress: number): string => {
  return `scaleX(${Math.min(1, Math.max(0, progress))})`;
};

interface SharedDriveDownloadActivityProps {
  readonly download: SharedDriveDownloadStatus;
  readonly title: string;
  readonly destination: string;
  readonly statusLabel: string;
  readonly isExpanded: boolean;
  readonly toggleLabel: string;
  readonly dismissLabel: string;
  readonly cancelLabel: string;
  readonly onToggle: () => void;
  readonly onDismiss: () => void;
}

const SharedDriveDownloadStatusPopup: FunctionComponent<SharedDriveDownloadActivityProps> = ({
  download,
  title,
  destination,
  statusLabel,
  isExpanded,
  toggleLabel,
  dismissLabel,
  cancelLabel,
  onToggle,
  onDismiss,
}) => {
  const isActive = isDownloadStatusActive(download);
  const isFailure = download.kind === 'failed';
  const terminalRole = isFailure ? 'alert' : 'status';
  const headerRole = isActive ? 'status' : terminalRole;
  const headerDescription = !isExpanded && !isActive ? statusLabel : destination;
  const rowStatusKind = isActive ? 'uploading' : 'uploaded';
  const rowsId = 'shared-drive-download-status-rows';
  return (
    <div css={sharedDriveUploadStatusPopupStyles} data-uie-name="shared-drive-upload-status-popup">
      <div role="group" aria-labelledby="shared-drive-download-title" css={sharedDriveUploadStatusPopupContentStyles}>
        <div
          css={sharedDriveUploadStatusPopupTextStyles}
          role={isActive || !isExpanded ? headerRole : undefined}
          aria-atomic="true"
        >
          <strong id="shared-drive-download-title" css={sharedDriveUploadStatusPopupTitleStyles} title={title}>
            {title}
          </strong>
          <span
            css={[
              sharedDriveUploadStatusPopupDestinationStyles,
              !isExpanded && {whiteSpace: 'normal', overflowWrap: 'anywhere'},
            ]}
            title={headerDescription}
          >
            {headerDescription}
          </span>
        </div>
        <div css={sharedDriveUploadStatusPopupHeaderActionsStyles}>
          <Button
            variant={ButtonVariant.SECONDARY}
            css={[sharedDriveUploadStatusPopupHeaderCancelStyles, {marginBottom: 0}]}
            onClick={isActive ? download.onCancel : onDismiss}
          >
            {isActive ? cancelLabel : dismissLabel}
          </Button>
          <IconButton
            variant={IconButtonVariant.SECONDARY}
            css={[sharedDriveUploadStatusPopupToggleStyles, {marginBottom: 0}]}
            aria-label={toggleLabel}
            aria-expanded={isExpanded}
            aria-controls={rowsId}
            onClick={onToggle}
          >
            <ChevronIcon
              direction={isExpanded ? 'down' : 'up'}
              css={sharedDriveUploadStatusPopupToggleIconStyles}
              color="currentColor"
              aria-hidden="true"
            />
          </IconButton>
        </div>
      </div>
      {(isActive || download.kind === 'completed') && (
        <div
          role={isActive ? 'progressbar' : undefined}
          aria-hidden={isActive ? undefined : true}
          aria-label={isActive ? download.fileName : undefined}
          aria-valuetext={isActive ? statusLabel : undefined}
          css={sharedDriveUploadStatusPopupProgressStyles(isExpanded, rowStatusKind)}
          data-uie-name="shared-drive-download-progress"
        />
      )}
      <div
        id={rowsId}
        role="list"
        aria-labelledby="shared-drive-download-title"
        css={sharedDriveUploadStatusPopupRowsStyles}
        hidden={!isExpanded}
      >
        <div css={[sharedDriveUploadStatusPopupRowStyles, {fontVariantNumeric: 'tabular-nums'}]} role="listitem">
          <div css={{display: 'flex', flex: 1, minWidth: 0}} role={isActive ? undefined : terminalRole}>
            <SharedDriveStatusRowLeading
              wrapStatus
              icon={
                <div css={sharedDriveUploadStatusPopupRowIconStyles} aria-hidden="true">
                  <FileTypeIcon extension="zip" size={24} />
                </div>
              }
              name={download.fileName}
              status={statusLabel}
              kind={isFailure ? 'failed' : rowStatusKind}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

interface SharedDriveMoveActivityProps {
  readonly move: SharedDriveMoveStatus;
  readonly title: string;
  readonly statusLabel: string;
  readonly statusMessage: string;
  readonly destination: string;
  readonly isExpanded: boolean;
  readonly toggleLabel: string;
  readonly dismissLabel: string;
  readonly reviewLabel?: string;
  readonly reviewingLabel?: string;
  readonly onToggle: () => void;
  readonly onDismiss: () => void;
  readonly onReview?: () => void;
}

interface SharedDriveUploadStatusPopupProps {
  /** The representative status used for the collapsed header and backwards compatibility. */
  readonly upload: SharedDriveUploadStatus;
  readonly uploads?: readonly SharedDriveUploadStatus[];
  readonly aggregateKind?: SharedDriveUploadStatusKind;
  readonly title: string;
  readonly statusLabel: string;
  readonly statusLabels?: ReadonlyMap<string, string>;
  readonly destination: string;
  readonly isExpanded: boolean;
  readonly toggleLabel: string;
  readonly cancelLabel: string;
  readonly headerCancelLabel?: string;
  readonly dismissLabel?: string;
  readonly dismissAriaLabel?: string;
  readonly canDismiss?: boolean;
  readonly retryLabel: string;
  readonly isCancelling: UploadActionState;
  readonly isRetrying: UploadActionState;
  readonly onToggle: () => void;
  readonly onCancelAll: () => void;
  readonly onCancelUpload: (uploadId: string) => void;
  readonly onRetry: (uploadId: string) => void;
  readonly onDismissAll?: () => void;
  readonly onDismissRow?: (uploadId: string) => void;
}

const isActionPending = (state: UploadActionState, uploadId: string): boolean => {
  return typeof state === 'function' ? state(uploadId) : state;
};

const getMoveRowStatusKind = (move: SharedDriveMoveStatus): SharedDriveUploadStatusKind => {
  if (move.kind === 'processing') {
    return 'uploading';
  }
  if (move.kind === 'completed') {
    return 'uploaded';
  }
  return 'queued';
};

const statusIcon = (upload: SharedDriveUploadStatus): ReactNode => {
  if (upload.isFolder && upload.kind !== 'failed') {
    return <FolderIcon css={sharedDriveUploadStatusPopupRowIconStyles} aria-hidden="true" />;
  }

  if (upload.kind === 'uploading' || upload.kind === 'queued') {
    return (
      <SharedDriveUploadStatusIcon
        css={sharedDriveUploadStatusPopupRowIconStyles}
        aria-hidden="true"
        data-uie-name={`shared-drive-upload-${upload.kind}`}
      />
    );
  }

  if (upload.kind === 'uploaded') {
    const fileExtension = getFileExtension(upload.fileName);

    return (
      <div
        css={sharedDriveUploadStatusPopupRowIconStyles}
        aria-hidden="true"
        data-uie-name="shared-drive-upload-uploaded"
      >
        <FileTypeIcon extension={isNonEmptyString(fileExtension) ? fileExtension : 'pdf'} size={24} />
      </div>
    );
  }

  return (
    <div
      css={sharedDriveUploadStatusPopupErrorIconStyles}
      aria-hidden="true"
      data-uie-name="shared-drive-upload-failed"
    >
      <AlertIcon css={sharedDriveUploadStatusPopupErrorIconInnerStyles} color="currentColor" />
    </div>
  );
};

interface SharedDriveStatusRowLeadingProps {
  readonly icon: ReactNode;
  readonly name: string;
  readonly status: string;
  readonly kind: SharedDriveUploadStatusKind;
  readonly wrapStatus: boolean;
}

const SharedDriveStatusRowLeading: FunctionComponent<SharedDriveStatusRowLeadingProps> = ({
  icon,
  name,
  status,
  kind,
  wrapStatus,
}) => {
  return (
    <div css={[sharedDriveUploadStatusPopupRowLeadingStyles, wrapStatus && {flex: '1 1 auto'}]}>
      {icon}
      <div css={sharedDriveUploadStatusPopupRowTextStyles}>
        <strong css={sharedDriveUploadStatusPopupRowFileNameStyles} title={name}>
          {name}
        </strong>
        <span
          css={[
            sharedDriveUploadStatusPopupRowStatusStyles(kind),
            wrapStatus && {whiteSpace: 'normal', overflowWrap: 'anywhere', overflow: 'visible', textOverflow: 'clip'},
          ]}
          title={status}
        >
          {status}
        </span>
      </div>
    </div>
  );
};

const renderProgress = (upload: SharedDriveUploadStatus, isExpanded: boolean): ReactNode => {
  if (upload.isTransferActive && upload.hasProgress) {
    return (
      <div
        role="progressbar"
        aria-label={upload.fileName}
        aria-valuemin={0}
        aria-valuemax={PROGRESS_PERCENTAGE_MAX}
        aria-valuenow={Math.round(upload.progress * PROGRESS_PERCENTAGE_MAX)}
        css={sharedDriveUploadStatusPopupDeterminateProgressStyles(isExpanded)}
        style={{transform: getProgressTransform(upload.progress)}}
        data-uie-name="shared-drive-upload-progress"
      />
    );
  }

  if (upload.isTransferActive) {
    return (
      <div
        role="progressbar"
        aria-label={upload.fileName}
        css={sharedDriveUploadStatusPopupProgressStyles(isExpanded)}
        data-uie-name="shared-drive-upload-progress"
      />
    );
  }

  if (upload.kind !== 'queued') {
    const isUploaded = upload.kind === 'uploaded';
    return (
      <div
        role={isUploaded ? 'progressbar' : undefined}
        aria-label={isUploaded ? upload.fileName : undefined}
        aria-valuemin={isUploaded ? 0 : undefined}
        aria-valuemax={isUploaded ? PROGRESS_PERCENTAGE_MAX : undefined}
        aria-valuenow={isUploaded ? PROGRESS_PERCENTAGE_MAX : undefined}
        aria-hidden={isUploaded ? undefined : true}
        css={sharedDriveUploadStatusPopupProgressStyles(isExpanded, upload.kind)}
        data-uie-name="shared-drive-upload-progress"
      />
    );
  }

  return null;
};

const SharedDriveUploadStatusPopupContent: FunctionComponent<SharedDriveUploadStatusPopupProps> = ({
  upload,
  uploads = [upload],
  aggregateKind = upload.kind,
  title,
  statusLabel,
  statusLabels,
  destination,
  isExpanded,
  toggleLabel,
  cancelLabel,
  headerCancelLabel = cancelLabel,
  dismissLabel = cancelLabel,
  dismissAriaLabel = dismissLabel,
  canDismiss = upload.kind === 'uploaded',
  retryLabel,
  isCancelling,
  isRetrying,
  onToggle,
  onCancelAll,
  onCancelUpload,
  onRetry,
  onDismissAll,
  onDismissRow,
}: SharedDriveUploadStatusPopupProps) => {
  const statusRowId =
    uploads.length === 1 ? `shared-drive-upload-status-${upload.uploadId}` : 'shared-drive-upload-status-rows';
  const rowStatusLabel = (row: SharedDriveUploadStatus): string => {
    return statusLabels?.get(row.uploadId) ?? statusLabel;
  };

  return (
    <div css={sharedDriveUploadStatusPopupStyles} data-uie-name="shared-drive-upload-status-popup">
      <div
        role="group"
        aria-labelledby="shared-drive-upload-status-title"
        css={sharedDriveUploadStatusPopupContentStyles}
        data-uie-name="shared-drive-upload-status-header"
      >
        <div
          className="shared-drive-upload-status-popup__header-text"
          css={sharedDriveUploadStatusPopupTextStyles}
          role="status"
          aria-live="polite"
        >
          <strong id="shared-drive-upload-status-title" css={sharedDriveUploadStatusPopupTitleStyles} title={title}>
            {title}
          </strong>
          <span css={sharedDriveUploadStatusPopupDestinationStyles} title={destination}>
            {destination}
          </span>
        </div>
        <div css={sharedDriveUploadStatusPopupHeaderActionsStyles}>
          {uploads.some(row => {
            return row.cancellableUploadIds.length > 0;
          }) && (
            <button
              type="button"
              css={sharedDriveUploadStatusPopupHeaderCancelStyles}
              disabled={uploads.some(row => {
                return isActionPending(isCancelling, row.uploadId);
              })}
              data-uie-name="shared-drive-upload-header-cancel"
              onClick={onCancelAll}
            >
              {headerCancelLabel}
            </button>
          )}
          {canDismiss && (
            <button
              type="button"
              css={sharedDriveUploadStatusPopupHeaderCancelStyles}
              aria-label={dismissAriaLabel}
              data-uie-name="shared-drive-upload-header-dismiss"
              onClick={onDismissAll}
            >
              {dismissLabel}
            </button>
          )}
          <button
            type="button"
            css={sharedDriveUploadStatusPopupToggleStyles}
            aria-label={toggleLabel}
            aria-expanded={isExpanded}
            aria-controls={statusRowId}
            data-uie-name="shared-drive-upload-status-toggle"
            onClick={onToggle}
          >
            <ChevronIcon
              direction={isExpanded ? 'down' : 'up'}
              css={sharedDriveUploadStatusPopupToggleIconStyles}
              color="currentColor"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
      {isExpanded && renderProgress(upload, true)}
      <div
        id={statusRowId}
        role="list"
        aria-labelledby="shared-drive-upload-status-title"
        css={sharedDriveUploadStatusPopupRowsStyles}
        data-uie-name="shared-drive-upload-status-rows"
        hidden={!isExpanded}
      >
        {uploads.map(row => {
          return (
            <div
              key={row.uploadId}
              css={sharedDriveUploadStatusPopupRowStyles}
              role="listitem"
              data-uie-name="shared-drive-upload-status-row"
            >
              <SharedDriveStatusRowLeading
                wrapStatus={false}
                icon={statusIcon(row)}
                name={row.fileName}
                status={rowStatusLabel(row)}
                kind={row.kind}
              />
              <div
                css={
                  row.kind === 'failed'
                    ? sharedDriveUploadStatusPopupFailedRowActionsStyles
                    : sharedDriveUploadStatusPopupRowActionsStyles
                }
              >
                {row.retryableUploads.length > 0 && (
                  <button
                    type="button"
                    css={sharedDriveUploadStatusPopupRowActionButtonStyles}
                    aria-label={retryLabel}
                    disabled={isActionPending(isRetrying, row.uploadId)}
                    data-uie-name="shared-drive-upload-retry"
                    onClick={() => {
                      return onRetry(row.uploadId);
                    }}
                  >
                    <ReloadIcon
                      css={sharedDriveUploadStatusPopupRowActionIconStyles}
                      color="currentColor"
                      aria-hidden="true"
                    />
                  </button>
                )}
                {row.cancellableUploadIds.length > 0 && (
                  <button
                    type="button"
                    css={sharedDriveUploadStatusPopupRowCancelStyles}
                    aria-label={cancelLabel}
                    disabled={isActionPending(isCancelling, row.uploadId)}
                    data-uie-name="shared-drive-upload-cancel"
                    onClick={() => {
                      return onCancelUpload(row.uploadId);
                    }}
                  >
                    <CloseIcon color="currentColor" aria-hidden="true" />
                  </button>
                )}
                {row.kind === 'failed' && (
                  <button
                    type="button"
                    css={sharedDriveUploadStatusPopupRowCancelStyles}
                    aria-label={dismissAriaLabel}
                    data-uie-name="shared-drive-upload-dismiss"
                    onClick={() => {
                      return onDismissRow?.(row.uploadId);
                    }}
                  >
                    <CloseIcon color="currentColor" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!isExpanded && aggregateKind !== 'queued' && renderProgress(upload, false)}
    </div>
  );
};

const moveItemIcon = (item: SharedDriveMoveStatus['items'][number]): ReactNode => {
  if (item.isFolder) {
    return <FolderIcon css={sharedDriveUploadStatusPopupRowIconStyles} aria-hidden="true" />;
  }

  const fileExtension = getFileExtension(item.name);
  return (
    <div css={sharedDriveUploadStatusPopupRowIconStyles} aria-hidden="true">
      <FileTypeIcon extension={isNonEmptyString(fileExtension) ? fileExtension : 'pdf'} size={24} />
    </div>
  );
};

export const SharedDriveUploadStatusPopup: FunctionComponent<
  SharedDriveUploadStatusPopupProps | SharedDriveMoveActivityProps | SharedDriveDownloadActivityProps
> = props => {
  if ('download' in props) {
    return <SharedDriveDownloadStatusPopup {...props} />;
  }
  if ('move' in props) {
    const {
      move,
      title,
      statusLabel,
      statusMessage,
      destination,
      isExpanded,
      toggleLabel,
      dismissLabel,
      reviewLabel,
      reviewingLabel,
      onToggle,
      onDismiss,
      onReview,
    } = props;
    const rowStatusKind = getMoveRowStatusKind(move);
    const rowsId = 'shared-drive-move-status-rows';
    const isMoveWarning = move.kind !== 'processing' && move.kind !== 'completed';
    const isReviewing = move.isReviewing === true;

    return (
      <div css={sharedDriveUploadStatusPopupStyles} data-uie-name="shared-drive-upload-status-popup">
        <div
          role="group"
          aria-labelledby="shared-drive-move-status-title"
          css={sharedDriveUploadStatusPopupContentStyles}
          data-uie-name="shared-drive-upload-status-header"
        >
          <div css={sharedDriveUploadStatusPopupTextStyles} role="status" aria-live="polite">
            <strong id="shared-drive-move-status-title" css={sharedDriveUploadStatusPopupTitleStyles} title={title}>
              {title}
            </strong>
            <span css={sharedDriveUploadStatusPopupDestinationStyles} title={destination}>
              {destination}
            </span>
          </div>
          <div css={sharedDriveUploadStatusPopupHeaderActionsStyles}>
            {isMoveWarning && onReview !== undefined && reviewLabel !== undefined && (
              <button
                type="button"
                css={sharedDriveUploadStatusPopupHeaderCancelStyles}
                disabled={isReviewing}
                aria-busy={isReviewing}
                onClick={onReview}
              >
                {isReviewing ? (reviewingLabel ?? reviewLabel) : reviewLabel}
              </button>
            )}
            <button
              type="button"
              css={sharedDriveUploadStatusPopupHeaderCancelStyles}
              aria-label={dismissLabel}
              onClick={onDismiss}
            >
              {dismissLabel}
            </button>
            <button
              type="button"
              css={sharedDriveUploadStatusPopupToggleStyles}
              aria-label={toggleLabel}
              aria-expanded={isExpanded}
              aria-controls={rowsId}
              onClick={onToggle}
            >
              <ChevronIcon
                direction={isExpanded ? 'down' : 'up'}
                css={sharedDriveUploadStatusPopupToggleIconStyles}
                color="currentColor"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        {isMoveWarning && (
          <p role="alert" css={sharedDriveUploadStatusPopupMoveAlertStyles}>
            {statusMessage}
          </p>
        )}
        {move.kind === 'processing' && (
          <div
            role="progressbar"
            aria-label={statusLabel}
            css={sharedDriveUploadStatusPopupProgressStyles(isExpanded)}
            data-uie-name="shared-drive-move-progress"
          />
        )}
        {move.kind === 'completed' && (
          <div
            role="progressbar"
            aria-label={statusLabel}
            aria-valuemin={0}
            aria-valuemax={PROGRESS_PERCENTAGE_MAX}
            aria-valuenow={PROGRESS_PERCENTAGE_MAX}
            css={sharedDriveUploadStatusPopupProgressStyles(isExpanded, 'uploaded')}
            data-uie-name="shared-drive-move-progress"
          />
        )}
        <div
          id={rowsId}
          role="list"
          aria-labelledby="shared-drive-move-status-title"
          css={sharedDriveUploadStatusPopupRowsStyles}
          hidden={!isExpanded}
        >
          {move.items.map(item => {
            return (
              <div key={item.id} css={sharedDriveUploadStatusPopupRowStyles} role="listitem">
                <SharedDriveStatusRowLeading
                  wrapStatus={false}
                  icon={moveItemIcon(item)}
                  name={item.name}
                  status={statusLabel}
                  kind={rowStatusKind}
                />
                <div css={sharedDriveUploadStatusPopupRowActionsStyles} aria-hidden="true" />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return <SharedDriveUploadStatusPopupContent {...props} />;
};
