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

import {DragEvent, ReactNode, useCallback, useEffect, useRef, useState, type FunctionComponent} from 'react';

import {getSharedDriveDroppedFiles} from './getSharedDriveDroppedFiles';
import {
  contentStyles,
  descriptionStyles,
  dropzoneStyles,
  iconWrapperStyles,
  overlayActiveStyles,
  overlayStyles,
  textWrapperStyles,
  titleStyles,
} from './sharedDriveDropzone.styles';

import {useApplicationContext} from '../../../page/rootProvider';
import {BlockIcon} from '../../../uiKit/dataDisplay/icon/blockIcon';

interface SharedDriveDropzoneProps {
  readonly children: ReactNode;
  readonly dragStateResetKey?: number;
  readonly isEnabled: boolean;
  readonly isFileDropAllowed: boolean;
  readonly isOverlaySuppressed?: boolean;
  readonly onDragStateReset?: () => void;
  readonly onDropFiles: (files: readonly File[]) => void;
  readonly onDropReadError: () => void;
}

const dragEventContainsFiles = (event: DragEvent<HTMLElement>): boolean => {
  return Array.from(event.dataTransfer.types).includes('Files');
};

const preventDefaultFileDrop = (event: DragEvent<HTMLElement>): void => {
  event.preventDefault();
  event.stopPropagation();
};

const UploadFilesIcon: FunctionComponent = () => {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M0 21L24 21V24L0 24L0 21ZM10.5 16.5H13.5L13.5 6L19.5 6L12 0L4.5 6H10.5L10.5 16.5Z"
        fill="currentColor"
      />
    </svg>
  );
};

export const SharedDriveDropzone: FunctionComponent<SharedDriveDropzoneProps> = ({
  children,
  dragStateResetKey,
  isEnabled,
  isFileDropAllowed,
  isOverlaySuppressed = false,
  onDragStateReset,
  onDropFiles,
  onDropReadError,
}: SharedDriveDropzoneProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const nestedDragEventCount = useRef(0);
  const isOverlayActive = isDraggingFiles && isEnabled && !isOverlaySuppressed;
  const isRestricted = !isFileDropAllowed;
  const overlayTitle = isRestricted
    ? translate('conversationFileUploadRestrictedOverlayTitle')
    : translate('sharedDriveDropOverlayTitle');
  const overlayDescription = isRestricted
    ? translate('conversationFileUploadRestrictedOverlayDescription')
    : translate('sharedDriveDropOverlayDescription');

  const resetDragState = useCallback(
    ({notifyParent = false}: {readonly notifyParent?: boolean} = {}): void => {
      nestedDragEventCount.current = 0;
      setIsDraggingFiles(false);
      if (notifyParent) {
        onDragStateReset?.();
      }
    },
    [onDragStateReset],
  );

  useEffect(() => {
    resetDragState();
  }, [dragStateResetKey, resetDragState]);

  useEffect(() => {
    if (!isDraggingFiles) {
      return undefined;
    }

    const resetActiveDragState = (): void => {
      return resetDragState({notifyParent: true});
    };

    window.addEventListener('drop', resetActiveDragState);
    window.addEventListener('dragend', resetActiveDragState);
    window.addEventListener('blur', resetActiveDragState);

    return () => {
      window.removeEventListener('drop', resetActiveDragState);
      window.removeEventListener('dragend', resetActiveDragState);
      window.removeEventListener('blur', resetActiveDragState);
    };
  }, [isDraggingFiles, resetDragState]);

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragEventContainsFiles(event)) {
      return;
    }

    preventDefaultFileDrop(event);
    nestedDragEventCount.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragEventContainsFiles(event)) {
      return;
    }

    preventDefaultFileDrop(event);
    event.dataTransfer.dropEffect = isEnabled && isFileDropAllowed ? 'copy' : 'none';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragEventContainsFiles(event)) {
      return;
    }

    preventDefaultFileDrop(event);
    nestedDragEventCount.current -= 1;

    if (nestedDragEventCount.current <= 0) {
      resetDragState({notifyParent: true});
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    if (!dragEventContainsFiles(event)) {
      return;
    }

    preventDefaultFileDrop(event);
    resetDragState({notifyParent: true});
    if (isEnabled && isFileDropAllowed) {
      fireAndForgetInvoker.fireAndForget(async () => {
        await getSharedDriveDroppedFiles(event.dataTransfer).then(result => {
          if (result.isErr) {
            onDropReadError();
            return;
          }

          onDropFiles(result.value);
        });
      });
    }
  };

  return (
    <div
      css={dropzoneStyles}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-uie-name="shared-drive-dropzone"
    >
      <div css={isOverlayActive ? overlayActiveStyles : overlayStyles} aria-hidden={!isOverlayActive} role="status">
        <div css={contentStyles}>
          <span css={iconWrapperStyles}>
            {isRestricted ? <BlockIcon width={24} height={24} aria-hidden="true" /> : <UploadFilesIcon />}
          </span>
          <span css={textWrapperStyles}>
            <p css={titleStyles}>{overlayTitle}</p>
            <p css={descriptionStyles}>{overlayDescription}</p>
          </span>
        </div>
      </div>
      {children}
    </div>
  );
};
