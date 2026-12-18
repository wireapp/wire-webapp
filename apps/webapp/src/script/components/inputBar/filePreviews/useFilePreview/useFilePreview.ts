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

import {isNonEmptyString} from '@sindresorhus/is';

import {QualifiedId} from '../../../../apiClient/user/qualifiedId';
import {Config} from '../../../../config';
import {useApplicationContext} from '../../../../page/rootProvider';
import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {getFileExtension, trimFileExtension, formatBytes} from '../../../../util/util';
import {FileWithPreview, useFileUploadState} from '../../../conversation/useFilesUploadState/useFilesUploadState';
import {buildCellsUploadPath} from '../../../conversation/utils/buildCellsUploadPath';

interface FilePreviewParams {
  file: FileWithPreview;
  getCellsRepository: () => CellsRepository;
  conversationId: string;
  conversationQualifiedId: QualifiedId;
}

type UseFilePreviewResult = {
  name: string;
  extension: string;
  size: string;
  isError: boolean;
  handleDelete: () => void;
  handleRetry: () => Promise<void>;
};
export const useFilePreview = ({
  file,
  getCellsRepository,
  conversationId,
  conversationQualifiedId,
}: FilePreviewParams): UseFilePreviewResult => {
  const {fireAndForgetInvoker} = useApplicationContext();
  const {deleteFile, updateFile} = useFileUploadState();

  const name = trimFileExtension(file.name);
  const extension = getFileExtension(file.name);
  const size = formatBytes(file.size);

  const isLoading = file.uploadStatus === 'uploading';
  const isError = file.uploadStatus === 'error';

  const transformedName = isError ? `Upload failed: ${name}` : name;

  const cancelUpload = (): void => {
    const repositoryForCancellation = getCellsRepository();
    repositoryForCancellation.cancelUpload(file.id);
    deleteFile({conversationId, fileId: file.id});
  };

  const handleDelete = (): void => {
    if (isNonEmptyString(file.preview)) {
      URL.revokeObjectURL(file.preview);
    }

    if (isLoading) {
      cancelUpload();
      return;
    }

    const repositoryForDelete = getCellsRepository();
    deleteFile({conversationId, fileId: file.id});
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await repositoryForDelete.deleteNodeDraft({uuid: file.remoteUuid, versionId: file.remoteVersionId});
    });
  };

  const handleRetry = async (): Promise<void> => {
    const repositoryForRetry = getCellsRepository();

    try {
      updateFile({conversationId, fileId: file.id, data: {uploadStatus: 'uploading'}});
      const path = buildCellsUploadPath({
        conversationId,
        conversationQualifiedId,
        cellsWireDomain: Config.getConfig().CELLS_WIRE_DOMAIN,
        isDevelopment: process.env.NODE_ENV === 'development',
      });

      const {uuid, versionId} = await repositoryForRetry.uploadNodeDraft({
        uuid: file.id,
        file,
        path,
      });
      updateFile({
        conversationId,
        fileId: file.id,
        data: {remoteUuid: uuid, remoteVersionId: versionId, uploadStatus: 'success'},
      });
    } catch {
      updateFile({conversationId, fileId: file.id, data: {uploadStatus: 'error'}});
    }
  };

  return {
    name: transformedName,
    extension,
    size,
    isError,
    handleDelete,
    handleRetry,
  };
};
