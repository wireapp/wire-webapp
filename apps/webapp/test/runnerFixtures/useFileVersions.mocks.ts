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

import {vi} from 'vitest';

import type {RestVersion} from 'cells-sdk-ts';

import type {FileVersion} from '../../src/script/components/modals/fileHistoryModal/types';
import type {forcedDownloadFile} from '../../src/script/util/util';

type VitestMockingApi = typeof import('vitest').vi;
type FileNodeResponse = {readonly Path: string | null; readonly PreSignedGET?: {readonly Url: string}};
type GetNodeOptions = {readonly uuid: string};
type GetNodeVersionsOptions = {readonly uuid: string; readonly flags: readonly string[]};
type PromoteNodeDraftOptions = {readonly uuid: string; readonly versionId: string};

const vitestMockingApi = (globalThis as typeof globalThis & {readonly vi?: VitestMockingApi}).vi;

export const mockGetNode = vi.fn<(options: GetNodeOptions) => Promise<FileNodeResponse>>();
export const mockGetNodeVersions = vi.fn<(options: GetNodeVersionsOptions) => Promise<unknown[]>>();
export const mockPromoteNodeDraft = vi.fn<(options: PromoteNodeDraftOptions) => Promise<void>>();
export const mockForcedDownloadFile = vi.fn<typeof forcedDownloadFile>();

function createTsyringeMock(): Record<string, unknown> {
  return {
    container: {
      resolve: vi.fn(() => {
        return {
          getNode: mockGetNode,
          getNodeVersions: mockGetNodeVersions,
          promoteNodeDraft: mockPromoteNodeDraft,
        };
      }),
    },
    injectable: vi.fn(() => {
      return vi.fn();
    }),
    singleton: vi.fn(() => {
      return vi.fn();
    }),
  };
}

function createUtilMock(): Record<string, unknown> {
  return {
    forcedDownloadFile: (options: Parameters<typeof forcedDownloadFile>[0]) => {
      return mockForcedDownloadFile(options);
    },
    getFileExtension: (path: string) => {
      const fileExtensionMatch = path.match(/\.([^.]+)$/);

      return fileExtensionMatch?.[1] ?? '';
    },
    getName: (path: string) => {
      return path.split('/').at(-1) ?? '';
    },
  };
}

function groupVersionsByDateForTest(versions: Partial<RestVersion>[] | undefined): Record<string, FileVersion[]> {
  if (versions === undefined || versions.length === 0) {
    return {};
  }

  return {Today: versions as unknown as FileVersion[]};
}

function createFileVersionUtilsMock(): Record<string, unknown> {
  return {groupVersionsByDate: groupVersionsByDateForTest};
}

if (typeof jest !== 'undefined') {
  jest.doMock('tsyringe', createTsyringeMock);
  jest.doMock('../../src/script/util/util', createUtilMock);
  jest.doMock('../../src/script/components/modals/fileHistoryModal/utils/fileVersionUtils', createFileVersionUtilsMock);
} else if (vitestMockingApi !== undefined) {
  vitestMockingApi.doMock('tsyringe', createTsyringeMock);
  vitestMockingApi.doMock('../../src/script/util/util', createUtilMock);
  vitestMockingApi.doMock(
    '../../src/script/components/modals/fileHistoryModal/utils/fileVersionUtils',
    createFileVersionUtilsMock,
  );
} else {
  throw new Error('Expected Jest or Vitest to register file version mocks');
}
