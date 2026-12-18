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

import type {FunctionComponent} from 'react';

import {useAutoAnimate} from '@formkit/auto-animate/react';
import {container} from 'tsyringe';

import {AudioPreviewCard} from './audioPreviewCard/audioPreviewCard';
import {FilePreviewCard} from './filePreviewCard/filePreviewCard';
import {wrapperStyles} from './filePreviews.styles';
import {ImagePreviewCard} from './imagePreviewCard/imagePreviewCard';
import {useFilePreview} from './useFilePreview/useFilePreview';
import {VideoPreviewCard} from './videoPreviewCard/videoPreviewCard';

import {QualifiedId} from '../../../apiClient/user/qualifiedId';
import {isAudio, isVideo, isImage} from '../../../repositories/assets/assetMetaDataBuilder';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {isPreviewableImage} from '../../../util/imageUtil';
import {FileWithPreview} from '../../conversation/useFilesUploadState/useFilesUploadState';

interface FilePreviewsProps {
  files: FileWithPreview[];
  conversationId: string;
  conversationQualifiedId: QualifiedId;
}

export const FilePreviews: FunctionComponent<FilePreviewsProps> = ({
  files,
  conversationId,
  conversationQualifiedId,
}: FilePreviewsProps) => {
  const [wrapperRef] = useAutoAnimate();

  return (
    <div ref={wrapperRef} css={wrapperStyles}>
      {files.map(file => {
        return (
          <FilePreview
            key={file.id}
            file={file}
            conversationId={conversationId}
            conversationQualifiedId={conversationQualifiedId}
          />
        );
      })}
    </div>
  );
};

interface FilePreviewProps {
  file: FileWithPreview;
  cellsRepository?: CellsRepository;
  conversationId: string;
  conversationQualifiedId: QualifiedId;
}

const FilePreview: FunctionComponent<FilePreviewProps> = ({
  file,
  cellsRepository,
  conversationId,
  conversationQualifiedId,
}: FilePreviewProps) => {
  const {name, extension, size, isError, handleDelete, handleRetry} = useFilePreview({
    file,
    getCellsRepository: () => {
      return cellsRepository ?? container.resolve(CellsRepository);
    },
    conversationId,
    conversationQualifiedId,
  });

  if (isImage(file) && isPreviewableImage({mimeType: file.type, fileName: file.name})) {
    return (
      <ImagePreviewCard
        src={file.preview}
        onDelete={handleDelete}
        onRetry={handleRetry}
        isError={isError}
        uploadProgress={file.uploadProgress}
      />
    );
  }

  if (isAudio(file)) {
    return (
      <AudioPreviewCard
        extension={extension}
        name={name}
        size={size}
        onDelete={handleDelete}
        onRetry={handleRetry}
        isError={isError}
        uploadProgress={file.uploadProgress}
      />
    );
  }

  if (isVideo(file)) {
    return (
      <VideoPreviewCard
        src={file.preview}
        onDelete={handleDelete}
        onRetry={handleRetry}
        isError={isError}
        uploadProgress={file.uploadProgress}
      />
    );
  }

  return (
    <FilePreviewCard
      extension={extension}
      name={name}
      size={size}
      onDelete={handleDelete}
      onRetry={handleRetry}
      isError={isError}
      uploadProgress={file.uploadProgress}
    />
  );
};
