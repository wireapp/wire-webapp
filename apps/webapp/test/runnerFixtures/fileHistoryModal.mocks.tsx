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

import {vi} from 'vitest';

import type {useFileHistoryModal} from '../../src/script/components/modals/fileHistoryModal/hooks/useFileHistoryModal';
import type {useFileVersions} from '../../src/script/components/modals/fileHistoryModal/hooks/useFileVersions';
import type {FileInfo} from '../../src/script/components/modals/fileHistoryModal/types';

export const mockedUseFileHistoryModal = vi.fn<typeof useFileHistoryModal>();
export const mockedUseFileVersions = vi.fn<typeof useFileVersions>();

function renderFileHistoryHeader(options: {readonly file?: FileInfo}): ReactElement {
  return <div data-uie-name="file-history-header">{options.file?.name}</div>;
}

function renderFileHistoryContent(): ReactElement {
  return <div data-uie-name="file-history-content">Content</div>;
}

function renderFileLoader(): ReactElement {
  return <div data-uie-name="file-loader">Loading...</div>;
}

vi.doMock('../../src/script/components/modals/fileHistoryModal/hooks/useFileHistoryModal', () => {
  return {useFileHistoryModal: mockedUseFileHistoryModal};
});
vi.doMock('../../src/script/components/modals/fileHistoryModal/hooks/useFileVersions', () => {
  return {useFileVersions: mockedUseFileVersions};
});
vi.doMock('../../src/script/components/modals/fileHistoryModal/fileHistoryHeader', () => {
  return {FileHistoryHeader: renderFileHistoryHeader};
});
vi.doMock('../../src/script/components/modals/fileHistoryModal/fileHistoryContent', () => {
  return {FileHistoryContent: renderFileHistoryContent};
});
vi.doMock('../../src/script/components/fileFullscreenModal/fileLoader/fileLoader', () => {
  return {FileLoader: renderFileLoader};
});
