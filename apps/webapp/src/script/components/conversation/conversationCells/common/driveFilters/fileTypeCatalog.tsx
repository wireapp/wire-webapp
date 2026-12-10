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

import {ComponentType} from 'react';

import {ArchiveFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/archiveFileIcon';
import {AudioFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/audioFileIcon';
import {DocumentFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/documentFileIcon';
import {ImageFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/imageFileIcon';
import {PdfFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/pdfFileIcon';
import {PresentationFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/presentationFileIcon';
import {SpreadsheetFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/spreadsheetFileIcon';
import {TextFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/textFileIcon';
import {VideoFileIcon} from '../../../../../uiKit/dataDisplay/icon/files/videoFileIcon';
import type {TranslationKey} from '../../../../../util/localizerUtil/translationTypes';

type FileTypeLabelKey = Extract<TranslationKey, `cells.fileType.${string}`>;

export interface FileTypeCatalogEntry {
  readonly id: string;
  readonly labelKey: FileTypeLabelKey;
  readonly Icon: ComponentType;
  readonly mimeTerms: readonly string[];
}

export const FILE_TYPE_CATALOG: readonly FileTypeCatalogEntry[] = [
  {id: 'pdfs', labelKey: 'cells.fileType.pdfs', Icon: PdfFileIcon, mimeTerms: ['application/pdf']},
  {id: 'documents', labelKey: 'cells.fileType.documents', Icon: DocumentFileIcon, mimeTerms: ['*word*']},
  {id: 'pictures', labelKey: 'cells.fileType.pictures', Icon: ImageFileIcon, mimeTerms: ['image/*']},
  {
    id: 'spreadsheets',
    labelKey: 'cells.fileType.spreadsheets',
    Icon: SpreadsheetFileIcon,
    mimeTerms: ['*spreadsheet*', '*excel*'],
  },
  {
    id: 'presentations',
    labelKey: 'cells.fileType.presentations',
    Icon: PresentationFileIcon,
    mimeTerms: ['*presentation*', '*powerpoint*'],
  },
  {id: 'videos', labelKey: 'cells.fileType.videos', Icon: VideoFileIcon, mimeTerms: ['video/*']},
  {id: 'audio', labelKey: 'cells.fileType.audio', Icon: AudioFileIcon, mimeTerms: ['audio/*']},
  {
    id: 'archives',
    labelKey: 'cells.fileType.archives',
    Icon: ArchiveFileIcon,
    mimeTerms: [
      'application/zip',
      'application/vnd.rar',
      'application/x-7z-compressed',
      'application/x-tar',
      'application/gzip',
      'application/x-bzip2',
    ],
  },
  {id: 'text', labelKey: 'cells.fileType.text', Icon: TextFileIcon, mimeTerms: ['*text/plain*']},
];
