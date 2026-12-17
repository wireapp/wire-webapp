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

import {isNonEmptyArray} from '@sindresorhus/is';

import {fileNameStyles, itemStyles, listStyles} from './showFileDropzoneErrorModal.styles';

import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import {getFileExtension} from '../../../../util/util';
import {PrimaryModal} from '../../../modals/primaryModal';
import {FileTypeIcon} from '../../common/fileTypeIcon/fileTypeIcon';

interface ShowFileDropzoneErrorModalParams {
  title: string;
  message: string;
  invalidFiles: File[];
  translate: Translate;
}

export const showFileDropzoneErrorModal = ({
  title,
  message,
  invalidFiles,
  translate,
}: ShowFileDropzoneErrorModalParams): void => {
  // Timeout needed to display a modal
  setTimeout(() => {
    PrimaryModal.show(
      PrimaryModal.type.ACKNOWLEDGE,
      {
        text: {
          message: (
            <>
              {isNonEmptyArray(invalidFiles) && <InvalidFilesList invalidFiles={invalidFiles} />}
              <p>{message}</p>
            </>
          ),
          title,
        },
      },
      undefined,
      translate,
    );
  }, 0);
};

const InvalidFilesList: FunctionComponent<{invalidFiles: File[]}> = ({invalidFiles}: {invalidFiles: File[]}) => {
  return (
    <ul css={listStyles}>
      {invalidFiles.map(file => {
        return (
          <li key={file.name} css={itemStyles}>
            <FileTypeIcon extension={getFileExtension(file.name)} />
            <span css={fileNameStyles}>{file.name}</span>
          </li>
        );
      })}
    </ul>
  );
};
