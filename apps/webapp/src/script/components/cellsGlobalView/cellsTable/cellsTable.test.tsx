/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 3 of the License, or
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

import '../../../util/test/mock/wireEnvMock';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../test/vitest/reactTestSetup';

import {ReadableStream as NodeReadableStream} from 'node:stream/web';

import {render, screen, waitFor, type RenderResult} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Maybe} from 'true-myth';

import {CellsTable} from './cellsTable';

import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../page/testSupport/rootContextTestSupport';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {CellNode, CellNodeType} from '../../../types/cellNode';
import {THEME_ID} from '../../../uiKit/identity/theme/theme';
import {StyledApp} from '../../../uiKit/layout/styledApp/styledApp';
import {translateForTest} from '../../../util/test/translateForTest';
import * as utilities from '../../../util/util';
import * as archiveDownload from '../../conversation/conversationCells/cellsTable/streamArchiveToBrowser';
import {CELLS_SELF_USER_DRIVE_ROLE} from '../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

const createNode = (id: string, type: CellNodeType): CellNode => {
  return {
    id,
    path: `drive@example.com/${id}`,
    name: `${id} name`,
    sizeMb: '1 MB',
    sizeBytes: Maybe.nothing(),
    uploadedAtTimestamp: 0,
    owner: 'Owner',
    conversationName: 'Conversation',
    tags: [],
    presignedUrlExpiresAt: null,
    user: null,
    selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
    extension: '',
    type,
  };
};

const renderCellsTable = (
  themeId = THEME_ID.LIGHT,
  featureTogglesEnabled = true,
  onToggleSort = vi.fn(),
  nodes = [createNode('report', CellNodeType.FILE), createNode('file', CellNodeType.FILE)],
  cellsRepository = {} as CellsRepository,
  selectionEnabled = true,
): RenderResult => {
  const wrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: (key, substitutions) => {
        return key === 'cells.selection.selectItem' ? `Select ${substitutions?.name}` : translateForTest(key);
      },
      fireAndForgetInvoker: createExecutingFireAndForgetInvokerForTest(),
      isFeatureToggleEnabled: () => {
        return featureTogglesEnabled;
      },
    }),
  );

  return render(
    <StyledApp themeId={themeId}>
      <CellsTable
        nodes={nodes}
        cellsRepository={cellsRepository}
        selectionEnabled={selectionEnabled}
        getDirectionFor={() => {
          return undefined;
        }}
        isSortingEnabled
        onToggleSort={onToggleSort}
      />
    </StyledApp>,
    {wrapper},
  );
};

describe.each([THEME_ID.LIGHT, THEME_ID.DARK])('global Files table in the %s theme', themeId => {
  it.each([true, false])('gates bulk selection when feature toggles are %s', enabled => {
    renderCellsTable(themeId, enabled);

    expect(screen.getByRole('row', {name: /file name/})).toBeInTheDocument();
    expect(screen.getByRole('row', {name: /report name/})).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(enabled ? 3 : 0);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'cells.selection.clear'})).not.toBeInTheDocument();
  });

  it('opens a file from row options while selection is available', async () => {
    const user = userEvent.setup();
    renderCellsTable(themeId);

    await user.click(screen.getAllByRole('button', {name: 'cells.options.label'})[1]);
    await user.click(screen.getByRole('menuitem', {name: 'cells.options.open'}));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox', {hidden: true})).toHaveLength(3);
  });

  it('keeps name sorting available alongside selection', async () => {
    const user = userEvent.setup();
    const onToggleSort = vi.fn();
    renderCellsTable(themeId, true, onToggleSort);

    await user.click(screen.getByRole('button', {name: 'cells.tableRow.name'}));

    expect(onToggleSort).toHaveBeenCalledWith('name');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(3);
  });
});

describe('global Files bulk download', () => {
  beforeEach(() => {
    vi.spyOn(archiveDownload, 'streamArchiveToBrowser').mockImplementation(async ({openArchive}) => {
      const archive = await openArchive();
      await archive.pipeTo(new WritableStream());
    });
  });

  afterEach(() => {
    return vi.restoreAllMocks();
  });

  const createArchiveStream = (): ReadableStream<Uint8Array> => {
    return new NodeReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
        controller.close();
      },
    }) as unknown as ReadableStream<Uint8Array>;
  };

  it.each([
    ['same drive', 'drive@example.com/reports/nested/file.txt'],
    ['different drives', 'other@example.com/reports/nested/file.txt'],
    ['matching relative paths across drives', 'other@example.com/reports/report.txt'],
  ])('downloads two files in one archive with %s', async (_, secondPath) => {
    const user = userEvent.setup();
    const downloadSelectionArchive = vi.fn().mockImplementation(async () => {
      return createArchiveStream();
    });
    renderCellsTable(
      THEME_ID.LIGHT,
      true,
      vi.fn(),
      [
        {...createNode('report', CellNodeType.FILE), name: 'report.txt', path: 'drive@example.com/reports/report.txt'},
        {
          ...createNode('file', CellNodeType.FILE),
          name: secondPath.slice(secondPath.lastIndexOf('/') + 1),
          path: secondPath,
        },
      ],
      {downloadSelectionArchive} as unknown as CellsRepository,
    );
    const reportCheckbox = screen.getAllByRole('checkbox', {name: 'Select report.txt'})[0];
    reportCheckbox.focus();
    await user.keyboard('[Space]');
    expect(reportCheckbox).toBeChecked();
    await user.click(screen.getByRole('checkbox', {name: 'cells.selection.allItemsOnPage'}));
    await user.click(screen.getByRole('button', {name: 'cells.bulkDownload.button'}));
    await waitFor(() => {
      return expect(screen.getByRole('button', {name: 'cells.bulkDownload.button'})).toBeEnabled();
    });
    expect(downloadSelectionArchive).toHaveBeenCalledTimes(1);
    expect(downloadSelectionArchive).toHaveBeenCalledWith({
      paths: ['drive@example.com/reports/report.txt', secondPath],
      archiveParentPath: 'drive@example.com',
      abortController: expect.any(AbortController),
    });
    expect(screen.getByRole('button', {name: 'cells.bulkDownload.button'})).toBeEnabled();
    const selectAllCheckbox = screen.getByRole('checkbox', {name: 'cells.selection.allItemsOnPage'});
    await user.click(screen.getByRole('button', {name: 'cells.selection.clear'}));
    expect(screen.queryByRole('button', {name: 'cells.bulkDownload.button'})).not.toBeInTheDocument();
    expect(selectAllCheckbox).toHaveFocus();
  });

  it('returns focus to select all when clearing the selection with the keyboard', async () => {
    const user = userEvent.setup();
    renderCellsTable();

    await user.click(screen.getByRole('checkbox', {name: 'Select report name'}));

    const clearSelectionButton = screen.getByRole('button', {name: 'cells.selection.clear'});
    const selectAllCheckbox = screen.getByRole('checkbox', {name: 'cells.selection.allItemsOnPage'});
    clearSelectionButton.focus();
    await user.keyboard('[Enter]');

    expect(screen.queryByRole('button', {name: 'cells.selection.clear'})).not.toBeInTheDocument();
    expect(selectAllCheckbox).toHaveFocus();
  });

  it.each(['permissions', 'missing-path'] as const)('explains unavailable download for %s', async reason => {
    const user = userEvent.setup();
    const downloadSelectionArchive = vi.fn();
    const secondNode = createNode('file', CellNodeType.FILE);
    const nodes = [
      createNode('report', CellNodeType.FILE),
      {
        ...secondNode,
        ...(reason === 'permissions' ? {selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.VIEWER} : {}),
        path: reason === 'missing-path' ? '' : 'other@example.com/file.txt',
      },
    ];
    renderCellsTable(THEME_ID.DARK, true, vi.fn(), nodes, {downloadSelectionArchive} as unknown as CellsRepository);
    await user.click(screen.getByRole('checkbox', {name: 'Select report name'}));
    await user.click(screen.getByRole('checkbox', {name: 'Select file name'}));
    const button = screen.getByRole('button', {name: 'cells.bulkDownload.button'});
    expect(button).toBeDisabled();
    const key = reason === 'permissions' ? 'forbidden' : 'selection-unavailable';
    expect(button).toHaveAccessibleDescription(`cells.bulkDownload.unavailable.${key}`);
    await user.click(button);
    expect(downloadSelectionArchive).not.toHaveBeenCalled();
  });

  it('keeps individual downloads working', async () => {
    const user = userEvent.setup();
    const forcedDownloadFile = vi.spyOn(utilities, 'forcedDownloadFile').mockResolvedValue(undefined);
    renderCellsTable(THEME_ID.LIGHT, true, vi.fn(), [
      {...createNode('file', CellNodeType.FILE), url: 'https://example.com/file'},
    ]);
    await user.click(screen.getByRole('button', {name: 'cells.options.label'}));
    await user.click(screen.getByRole('menuitem', {name: 'cells.options.download'}));
    expect(forcedDownloadFile).toHaveBeenCalledWith({url: 'https://example.com/file', name: 'file name'});
  });

  it('does not offer bulk selection in search or filtered results', () => {
    renderCellsTable(
      THEME_ID.LIGHT,
      true,
      vi.fn(),
      [createNode('file', CellNodeType.FILE)],
      {} as CellsRepository,
      false,
    );
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', {name: 'cells.bulkDownload.button'})).not.toBeInTheDocument();
  });

  it('reports a download failure and retries with the current selection', async () => {
    const user = userEvent.setup();
    const downloadSelectionArchive = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async () => {
        return createArchiveStream();
      });
    renderCellsTable(THEME_ID.LIGHT, true, vi.fn(), undefined, {
      downloadSelectionArchive,
    } as unknown as CellsRepository);
    const file = screen.getByRole('checkbox', {name: 'Select file name'});
    await user.click(file);
    await user.click(screen.getByRole('button', {name: 'cells.bulkDownload.button'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('cells.bulkDownload.failed');
    await user.click(screen.getByRole('checkbox', {name: 'Select report name'}));
    await user.click(file);
    await user.click(screen.getByRole('button', {name: 'cells.bulkDownload.button'}));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', {name: 'cells.bulkDownload.button'})).toBeEnabled();
    });
    expect(downloadSelectionArchive).toHaveBeenCalledTimes(2);
    expect(downloadSelectionArchive).toHaveBeenLastCalledWith({
      paths: ['drive@example.com/report'],
      archiveParentPath: 'drive@example.com',
      abortController: expect.any(AbortController),
    });
  });
});
