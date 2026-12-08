/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

declare const vi: typeof import('vitest').vi;

function createImageMockModule(): Readonly<Record<string, unknown>> {
  return {
    AssetImage: () => {
      return <div>Image</div>;
    },
    __esModule: true,
  };
}

function createAudioAssetMockModule(): Readonly<Record<string, unknown>> {
  return {
    AudioAsset: () => {
      return <div>Audio</div>;
    },
    __esModule: true,
  };
}

function createFileAssetMockModule(): Readonly<Record<string, unknown>> {
  return {
    FileAsset: () => {
      return <div>File</div>;
    },
    __esModule: true,
  };
}

function createLinkPreviewAssetComponentMockModule(): Readonly<Record<string, unknown>> {
  return {
    LinkPreviewAsset: () => {
      return <div>Link Preview</div>;
    },
    __esModule: true,
  };
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/image/image', createImageMockModule);
  jest.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/audioAsset/audioAsset',
    createAudioAssetMockModule,
  );
  jest.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/fileAsset/fileAsset',
    createFileAssetMockModule,
  );
  jest.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/linkPreviewAssetComponent',
    createLinkPreviewAssetComponentMockModule,
  );
} else {
  vi.doMock('../../../src/script/components/image/image', createImageMockModule);
  vi.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/audioAsset/audioAsset',
    createAudioAssetMockModule,
  );
  vi.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/fileAsset/fileAsset',
    createFileAssetMockModule,
  );
  vi.doMock(
    '../../../src/script/components/messagesList/message/contentMessage/asset/linkPreviewAssetComponent',
    createLinkPreviewAssetComponentMockModule,
  );
}

export {};
