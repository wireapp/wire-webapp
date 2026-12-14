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

import {useState} from 'react';

import {isNullOrUndefined, isUndefined} from '@sindresorhus/is';
import {Accept, DropzoneInputProps, FileRejection, useDropzone, type DropzoneRootProps} from 'react-dropzone';

import {buildCellFileMetadata} from './buildCellFileMetadata/buildCellFileMetadata';
import {createFileDropHandler} from './createFileDropHandler/createFileDropHandler';
import {validateFiles, ValidationResult} from './fileValidation/fileValidation';
import {showFileDropzoneErrorModal} from './showFileDropzoneErrorModal/showFileDropzoneErrorModal';
import {transformAcceptedFiles} from './transformAcceptedFiles/transformAcceptedFiles';

import {Config} from '../../../config';
import type {RootContextValue} from '../../../page/rootProvider';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {getLogger} from '../../../util/logger';
import {FileWithPreview, useFileUploadState} from '../useFilesUploadState/useFilesUploadState';
import {buildCellsUploadPath} from '../utils/buildCellsUploadPath';
import {checkFileSharingPermission} from '../utils/checkFileSharingPermission';

const MAX_FILES = 10;
const IMAGE_FILE_TYPES = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

const CONFIG = Config.getConfig();

const logger = getLogger('FileDropzone');

type FolderUploadInputProps = DropzoneInputProps & {
  directory?: string;
  webkitdirectory?: string;
};

interface UseFilesUploadDropzoneParams {
  isTeam: boolean;
  isCellsEnabled: boolean;
  isDisabled: boolean;
  isFileDropAllowed: boolean;
  cellsRepository: CellsRepository;
  fireAndForgetInvoker: RootContextValue['fireAndForgetInvoker'];
  translate: RootContextValue['translate'];
  conversation?: Pick<Conversation, 'id' | 'qualifiedId'>;
  buildFileMetadata?: (file: File) => ReturnType<typeof buildCellFileMetadata>;
}

type UseFilesUploadDropzoneResult = {
  getRootProps: <T extends DropzoneRootProps>(props?: T) => T;
  getInputProps: (props?: DropzoneInputProps) => DropzoneInputProps | FolderUploadInputProps;
  openAllFilesView: () => void;
  openFolderView: () => void;
  openImageFilesView: () => void;
  handlePastedFile: (file: File) => Promise<void>;
  isDragAccept: boolean;
};
export const useFilesUploadDropzone = ({
  isTeam,
  isDisabled,
  isCellsEnabled,
  isFileDropAllowed,
  cellsRepository,
  fireAndForgetInvoker,
  translate,
  conversation = {id: '', qualifiedId: {id: '', domain: ''}},
  buildFileMetadata,
}: UseFilesUploadDropzoneParams): UseFilesUploadDropzoneResult => {
  const {addFiles, getFiles, updateFile} = useFileUploadState();
  const files = getFiles({conversationId: conversation.id});

  const [accept, setAccept] = useState<Accept | undefined>(undefined);
  const [isFolderUploadMode, setIsFolderUploadMode] = useState(false);

  const TEAM_MAX_SIZE = isCellsEnabled ? CONFIG.MAXIMUM_ASSET_FILE_SIZE_CELLS : CONFIG.MAXIMUM_ASSET_FILE_SIZE_TEAM;

  const MAX_SIZE = isTeam ? TEAM_MAX_SIZE : CONFIG.MAXIMUM_ASSET_FILE_SIZE_PERSONAL;

  const {
    getRootProps,
    getInputProps: getDropzoneInputProps,
    open,
    isDragAccept,
  } = useDropzone({
    maxSize: MAX_SIZE,
    noClick: true,
    noKeyboard: true,
    disabled: isDisabled,
    accept,
    onDrop: createFileDropHandler({
      isFileDropAllowed,
      onFileDrop: checkFileSharingPermission((acceptedFiles: File[], rejectedFiles: FileRejection[]) => {
        fireAndForgetInvoker.fireAndForget(async () => {
          try {
            await processIncomingFiles(acceptedFiles, rejectedFiles, files, MAX_SIZE, MAX_FILES, conversation.id);
          } catch (error: unknown) {
            logger.error('Processing incoming files failed', {error});
          }
        });
      }, translate),
    }),
    onError: (error: Error) => {
      logger.error('Dropping files failed', {error});
      showFileDropzoneErrorModal({
        title: translate('conversationFileUploadFailedHeading'),
        message: translate('conversationFileUploadFailedMessage'),
        invalidFiles: [],
        translate,
      });
    },
    onFileDialogOpen() {
      // Once the modal is open, we know what files it will accept.
      // After it closes/selects files, we want to reset the state immediately.
      // By resetting the state already at this stage, we are assured that the accept state will not be stale.
      setAccept(undefined);
      setIsFolderUploadMode(false);
    },
  });

  const getInputProps = (props: DropzoneInputProps = {}): DropzoneInputProps | FolderUploadInputProps => {
    const inputProps: DropzoneInputProps | FolderUploadInputProps = isFolderUploadMode
      ? {...props, directory: '', webkitdirectory: ''}
      : props;

    return getDropzoneInputProps(inputProps);
  };

  const processIncomingFiles = async (
    acceptedFiles: File[],
    rejectedFiles: FileRejection[],
    files: FileWithPreview[],
    maxSize: number,
    maxFiles: number,
    conversationId: string,
  ): Promise<void> => {
    const newFiles = [
      ...acceptedFiles,
      ...rejectedFiles.map(file => {
        return file.file;
      }),
    ];

    const validationResult = validateFiles({
      newFiles,
      currentFiles: files,
      maxSize,
      maxFiles,
      translate,
    });

    if (!validationResult.isValid) {
      const {error, invalidFiles} = validationResult as Extract<ValidationResult, {isValid: false}>;
      showFileDropzoneErrorModal({
        title: error.title,
        message: error.message,
        invalidFiles,
        translate,
      });
      return;
    }

    const transformedAcceptedFiles = transformAcceptedFiles(acceptedFiles);

    addFiles({conversationId, files: transformedAcceptedFiles});

    try {
      await attatchMetadataToFiles(transformedAcceptedFiles);
    } catch (error: unknown) {
      logger.warn('Attaching file metadata failed', {error});
    }

    await uploadFiles(transformedAcceptedFiles);
  };

  const handlePastedFile = async (file: File): Promise<void> => {
    await processIncomingFiles([file], [], files, MAX_SIZE, MAX_FILES, conversation.id);
  };

  const uploadFile = async (file: FileWithPreview): Promise<void> => {
    // Temporary solution to handle the local development
    // TODO: remove this once we have a proper way to handle the domain per env
    const path = buildCellsUploadPath({
      conversationId: conversation.id,
      conversationQualifiedId: conversation.qualifiedId,
      cellsWireDomain: CONFIG.CELLS_WIRE_DOMAIN,
      isDevelopment: process.env.NODE_ENV === 'development',
    });

    const decimalMultiplier = 100;

    try {
      const {uuid, versionId} = await cellsRepository.uploadNodeDraft({
        uuid: file.id,
        file,
        path,
        progressCallback: (progress: number) => {
          updateFile({
            conversationId: conversation.id,
            fileId: file.id,
            data: {uploadProgress: progress * decimalMultiplier},
          });
        },
      });

      updateFile({
        conversationId: conversation.id,
        fileId: file.id,
        data: {remoteUuid: uuid, remoteVersionId: versionId, uploadStatus: 'success'},
      });
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        return;
      }

      logger.error('Uploading file failed', {error});
      updateFile({conversationId: conversation.id, fileId: file.id, data: {uploadStatus: 'error'}});
      throw error;
    }
  };

  const uploadFiles = async (files: FileWithPreview[]): Promise<void> => {
    await Promise.all(
      files.map(async file => {
        await uploadFile(file);
      }),
    );
  };

  const attatchMetadataToFiles = async (files: FileWithPreview[]): Promise<void> => {
    await Promise.all(
      files.map(async file => {
        try {
          const metadata = isUndefined(buildFileMetadata)
            ? await buildCellFileMetadata(file, fireAndForgetInvoker)
            : await buildFileMetadata(file);

          if (isNullOrUndefined(metadata)) {
            return;
          }

          updateFile({
            conversationId: conversation.id,
            fileId: file.id,
            data: {...metadata},
          });
        } catch (error: unknown) {
          logger.warn('Building file metadata failed', {error});
        }
      }),
    );
  };

  // Using setTimeout to ensure state update is processed before opening the file dialog
  // This is necessary because react-dropzone's open() function needs the updated accept state
  const delayedOpen = (): void => {
    setTimeout(open, 0);
  };

  const openAllFilesView = (): void => {
    setAccept(undefined);
    setIsFolderUploadMode(false);
    delayedOpen();
  };

  const openFolderView = (): void => {
    setAccept(undefined);
    setIsFolderUploadMode(true);
    delayedOpen();
  };

  const openImageFilesView = (): void => {
    setIsFolderUploadMode(false);
    setAccept({
      'image/*': IMAGE_FILE_TYPES,
    });
    delayedOpen();
  };

  return {
    getRootProps,
    getInputProps,
    openAllFilesView,
    openFolderView,
    openImageFilesView,
    handlePastedFile,
    isDragAccept,
  };
};
