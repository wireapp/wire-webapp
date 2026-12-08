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

import type {ReactElement} from 'react';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

function renderImagePreviewCard(): ReactElement {
  return <div data-uie-name="image-preview-card" />;
}

function renderFilePreviewCard(): ReactElement {
  return <div data-uie-name="file-preview-card" />;
}

function createFilePreviewCardMocks(): {
  readonly imagePreviewCard: {readonly ImagePreviewCard: typeof renderImagePreviewCard};
  readonly filePreviewCard: {readonly FilePreviewCard: typeof renderFilePreviewCard};
} {
  return {
    imagePreviewCard: {ImagePreviewCard: renderImagePreviewCard},
    filePreviewCard: {FilePreviewCard: renderFilePreviewCard},
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/inputBar/filePreviews/imagePreviewCard/imagePreviewCard', () => {
    return createFilePreviewCardMocks().imagePreviewCard;
  });
  jest.doMock('../../../src/script/components/inputBar/filePreviews/filePreviewCard/filePreviewCard', () => {
    return createFilePreviewCardMocks().filePreviewCard;
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock(
    '../../../src/script/components/inputBar/filePreviews/imagePreviewCard/imagePreviewCard',
    () => {
      return createFilePreviewCardMocks().imagePreviewCard;
    },
  );
  vitestMockingApi.doMock(
    '../../../src/script/components/inputBar/filePreviews/filePreviewCard/filePreviewCard',
    () => {
      return createFilePreviewCardMocks().filePreviewCard;
    },
  );
} else {
  throw new Error('Expected Jest or Vitest to register file-preview card mocks');
}
