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

import {fn} from '@vitest/spy';

import type {useFileHistoryModal} from '../../../src/script/components/modals/fileHistoryModal/hooks/useFileHistoryModal';
import type {useFileVersions} from '../../../src/script/components/modals/fileHistoryModal/hooks/useFileVersions';
import type {FileInfo} from '../../../src/script/components/modals/fileHistoryModal/types';

type VitestMockingApi = typeof import('vitest').vi;

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

export const mockedUseFileHistoryModal = fn<typeof useFileHistoryModal>();
export const mockedUseFileVersions = fn<typeof useFileVersions>();

function renderFileHistoryHeader(options: {readonly file?: FileInfo}): ReactElement {
  return <div data-uie-name="file-history-header">{options.file?.name}</div>;
}

function renderFileHistoryContent(): ReactElement {
  return <div data-uie-name="file-history-content">Content</div>;
}

function renderFileLoader(): ReactElement {
  return <div data-uie-name="file-loader">Loading...</div>;
}

if (typeof jest !== 'undefined') {
  jest.doMock('../../../src/script/components/modals/fileHistoryModal/hooks/useFileHistoryModal', () => {
    return {useFileHistoryModal: mockedUseFileHistoryModal};
  });
  jest.doMock('../../../src/script/components/modals/fileHistoryModal/hooks/useFileVersions', () => {
    return {useFileVersions: mockedUseFileVersions};
  });
  jest.doMock('../../../src/script/components/modals/fileHistoryModal/fileHistoryHeader', () => {
    return {FileHistoryHeader: renderFileHistoryHeader};
  });
  jest.doMock('../../../src/script/components/modals/fileHistoryModal/fileHistoryContent', () => {
    return {FileHistoryContent: renderFileHistoryContent};
  });
  jest.doMock('../../../src/script/components/fileFullscreenModal/fileLoader/fileLoader', () => {
    return {FileLoader: renderFileLoader};
  });
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('../../../src/script/components/modals/fileHistoryModal/hooks/useFileHistoryModal', () => {
    return {useFileHistoryModal: mockedUseFileHistoryModal};
  });
  vitestMockingApi.doMock('../../../src/script/components/modals/fileHistoryModal/hooks/useFileVersions', () => {
    return {useFileVersions: mockedUseFileVersions};
  });
  vitestMockingApi.doMock('../../../src/script/components/modals/fileHistoryModal/fileHistoryHeader', () => {
    return {FileHistoryHeader: renderFileHistoryHeader};
  });
  vitestMockingApi.doMock('../../../src/script/components/modals/fileHistoryModal/fileHistoryContent', () => {
    return {FileHistoryContent: renderFileHistoryContent};
  });
  vitestMockingApi.doMock('../../../src/script/components/fileFullscreenModal/fileLoader/fileLoader', () => {
    return {FileLoader: renderFileLoader};
  });
} else {
  throw new Error('Expected Jest or Vitest to register file history modal mocks');
}
