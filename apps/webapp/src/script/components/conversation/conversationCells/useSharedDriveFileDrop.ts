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

import {useCallback} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import {getSharedDriveDropRejectionFeedback, handleSharedDriveDroppedFiles} from './sharedDriveDrop';
import type {SharedDriveUploadController} from './sharedDriveUploadController';

import {Config} from '../../../config';
import {allowsAllFiles, hasAllowedExtension} from '../../../util/fileTypeUtil';
import type {Translate} from '../../../util/localizerUtil/translationTypes';
import {showFileDropzoneErrorModal} from '../useFilesUploadDropzone/showFileDropzoneErrorModal/showFileDropzoneErrorModal';

type ShowFileDropzoneError = typeof showFileDropzoneErrorModal;

const CONFIG = Config.getConfig();

interface UseSharedDriveFileDropParameters {
  readonly conversationQualifiedId: string;
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly isInRecycleBin: boolean;
  readonly isUploadFilesEnabled: boolean;
  readonly onRefresh: () => void;
  readonly sharedDriveUploadController: SharedDriveUploadController;
  readonly showFileDropzoneError?: ShowFileDropzoneError;
  readonly translate: Translate;
  readonly uploadPath: string;
}

export const useSharedDriveFileDrop = ({
  conversationQualifiedId,
  fireAndForgetInvoker,
  isInRecycleBin,
  isUploadFilesEnabled,
  onRefresh,
  sharedDriveUploadController,
  showFileDropzoneError = showFileDropzoneErrorModal,
  translate,
  uploadPath,
}: UseSharedDriveFileDropParameters): ((files: readonly File[], targetUploadPath?: string) => void) => {
  return useCallback(
    (files: readonly File[], targetUploadPath = uploadPath): void => {
      return handleSharedDriveDroppedFiles(files, {
        conversationQualifiedId,
        fireAndForgetInvoker,
        isAcceptedFile: file => {
          return allowsAllFiles() || hasAllowedExtension(file.name);
        },
        isInRecycleBin,
        isUploadFilesEnabled,
        maxFileSize: CONFIG.MAXIMUM_ASSET_FILE_SIZE_CELLS,
        onRefresh,
        onReject: rejection => {
          const feedback = getSharedDriveDropRejectionFeedback(
            rejection,
            translate,
            CONFIG.MAXIMUM_ASSET_FILE_SIZE_CELLS,
          );

          showFileDropzoneError({...feedback, translate});
        },
        sharedDriveUploadController,
        uploadPath: targetUploadPath,
      });
    },
    [
      conversationQualifiedId,
      fireAndForgetInvoker,
      isInRecycleBin,
      isUploadFilesEnabled,
      onRefresh,
      sharedDriveUploadController,
      showFileDropzoneError,
      translate,
      uploadPath,
    ],
  );
};
