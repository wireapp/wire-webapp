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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {
  filterSharedDriveUploadFiles,
  type SharedDriveUploadRejection,
  type SharedDriveUploadRejectionReason,
  validateSharedDriveUploadFiles,
} from './sharedDriveUploadValidation';

import type {Translate} from '../../../util/localizerUtil/translationTypes';

export type SharedDriveDropRejectionReason = SharedDriveUploadRejectionReason | 'readFailed';
export type SharedDriveDropRejection =
  | SharedDriveUploadRejection
  | {
      readonly reason: 'readFailed';
      readonly invalidFiles: readonly File[];
    };

export interface SharedDriveDropFeedback {
  readonly title: string;
  readonly message: string;
  readonly invalidFiles: File[];
}

interface SharedDriveDropDependencies {
  readonly fireAndForgetInvoker: FireAndForgetInvoker;
  readonly sharedDriveUploadController: SharedDriveUploadController;
  readonly conversationQualifiedId: string;
  readonly uploadPath: string;
  readonly onRefresh: () => void;
  readonly onReject: (rejection: SharedDriveDropRejection) => void;
  readonly isUploadFilesEnabled: boolean;
  readonly isInRecycleBin: boolean;
  readonly maxFileSize: number;
  readonly isAcceptedFile: (file: File) => boolean;
}

const BYTES_IN_MEGABYTE = 1_048_576;

export const handleSharedDriveDroppedFiles = (
  files: readonly File[],
  {
    fireAndForgetInvoker,
    sharedDriveUploadController,
    conversationQualifiedId,
    uploadPath,
    onRefresh,
    onReject,
    isUploadFilesEnabled,
    isInRecycleBin,
    maxFileSize,
    isAcceptedFile,
  }: SharedDriveDropDependencies,
): void => {
  const uploadFiles = filterSharedDriveUploadFiles(files);
  if (uploadFiles.length === 0) {
    return;
  }

  const validation = validateSharedDriveUploadFiles(uploadFiles, {
    isUploadFilesEnabled,
    isInRecycleBin,
    maxFileSize,
    isAcceptedFile,
  });

  if (validation.isErr) {
    onReject(validation.error);
    return;
  }

  fireAndForgetInvoker.fireAndForget(() => {
    return sharedDriveUploadController.upload(uploadFiles, uploadPath, onRefresh, conversationQualifiedId);
  });
};

export const getSharedDriveDropRejectionFeedback = (
  {reason, invalidFiles}: SharedDriveDropRejection,
  translate: Translate,
  maxFileSize: number,
): SharedDriveDropFeedback => {
  if (reason === 'tooLarge') {
    return {
      title: translate('conversationFileUploadFailedTooLargeFilesHeading'),
      message: translate('conversationFileUploadFailedTooLargeFilesMessage', {
        maxSize: maxFileSize / BYTES_IN_MEGABYTE,
      }),
      invalidFiles: [...invalidFiles],
    };
  }

  if (reason === 'notAccepted') {
    return {
      title: translate('conversationFileUploadFailedHeading'),
      message: translate('sharedDriveDropUnsupportedFileMessage'),
      invalidFiles: [...invalidFiles],
    };
  }

  if (reason === 'invalidName') {
    return {
      title: translate('conversationFileUploadFailedHeading'),
      message: translate('cells.nodeName.invalidCharactersError'),
      invalidFiles: [],
    };
  }

  if (reason === 'recycleBin') {
    return {
      title: translate('conversationFileUploadFailedHeading'),
      message: translate('sharedDriveDropRecycleBinMessage'),
      invalidFiles: [],
    };
  }

  if (reason === 'notAllowed') {
    return {
      title: translate('conversationFileUploadRestrictedOverlayTitle'),
      message: translate('conversationFileUploadRestrictedOverlayDescription'),
      invalidFiles: [],
    };
  }

  if (reason === 'readFailed') {
    return {
      title: translate('conversationFileUploadFailedHeading'),
      message: translate('sharedDriveDropReadFailedMessage'),
      invalidFiles: [],
    };
  }

  return {
    title: translate('conversationFileUploadFailedHeading'),
    message: translate('conversationFileUploadFailedMessage'),
    invalidFiles: [],
  };
};
