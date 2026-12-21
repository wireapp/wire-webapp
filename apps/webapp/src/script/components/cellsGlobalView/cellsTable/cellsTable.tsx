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

import {useId, useRef, useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {flexRender, getCoreRowModel, type Header, useReactTable} from '@tanstack/react-table';

import {CellsFilePreviewModal} from './cellsFilePreviewModal/cellsFilePreviewModal';
import {
  headerCellStyles,
  tableActionsCellStyles,
  tableCellRow,
  tableCellStyles,
  tableStyles,
  wrapperWithRowsStyles,
  wrapperStyles,
} from './cellsTable.styles';
import {getCellsTableColumns, getCellsTableDataCellLabels} from './cellsTableColumns/cellsTableColumns';
import {FilePreviewProvider} from './common/cellsFilePreviewModalContext/cellsFilePreviewModalContext';

import {driveBulkDownloadFeatureToggleName} from '../../../featureToggles/startupFeatureToggleNames';
import {useApplicationContext} from '../../../page/rootProvider';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {CellNode} from '../../../types/cellNode';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {Checkbox} from '../../../uiKit/inputs/checkbox/checkbox';
import {downloadBlob, formatBytes} from '../../../util/fileDownload';
import {CellsSelectionBar} from '../../cells/common/cellsSelectionBar/cellsSelectionBar';
import {
  selectionActionButtonStyles,
  selectionBarContainerStyles,
} from '../../cells/common/cellsSelectionBar/cellsSelectionBar.styles';
import {CellsSelectionCheckbox} from '../../cells/common/cellsSelectionCheckbox/cellsSelectionCheckbox';
import {useBulkDownloadSelection} from '../../conversation/conversationCells/cellsTable/useBulkDownloadSelection';
import {
  CELLS_ACTION,
  canPerformCellsAction,
} from '../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {CellsSortDirection} from '../../conversation/conversationCells/common/cellsSortIcon/cellsSortIcon';
import {
  CellsSortField,
  SORTABLE_COLUMN_FIELD,
  toAriaSort,
} from '../../conversation/conversationCells/common/useCellsSorting/useCellsSorting';

interface CellsTableProps {
  nodes: CellNode[];
  selectionEnabled: boolean;
  cellsRepository: CellsRepository;
  getDirectionFor: (field: CellsSortField) => CellsSortDirection | undefined;
  isSortingEnabled: boolean;
  onToggleSort: (field: CellsSortField) => void;
}

interface CellsTableHeaderCellProps {
  header: Header<CellNode, unknown>;
  getDirectionFor: (field: CellsSortField) => CellsSortDirection | undefined;
  isSortingEnabled: boolean;
}

const CellsTableHeaderCell: FunctionComponent<CellsTableHeaderCellProps> = ({
  header,
  getDirectionFor,
  isSortingEnabled,
}: CellsTableHeaderCellProps) => {
  const sortField = SORTABLE_COLUMN_FIELD[header.column.id];
  const ariaSort = isSortingEnabled && isNonEmptyString(sortField) ? toAriaSort(getDirectionFor(sortField)) : undefined;

  return (
    <th
      css={headerCellStyles}
      colSpan={header.colSpan}
      aria-sort={ariaSort}
      style={{
        width: header.id === 'name' ? undefined : header.getSize(),
      }}
    >
      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
    </th>
  );
};

export const CellsTable: FunctionComponent<CellsTableProps> = ({
  nodes,
  cellsRepository,
  getDirectionFor,
  isSortingEnabled,
  onToggleSort,
  selectionEnabled,
}: CellsTableProps) => {
  const {fireAndForgetInvoker, translate, isFeatureToggleEnabled} = useApplicationContext();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const descriptionId = useId();
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const isSelectionEnabled = selectionEnabled && isFeatureToggleEnabled(driveBulkDownloadFeatureToggleName);
  const selectedNodes = nodes.filter(node => {
    return selectedIds.has(node.id);
  });
  const bulkDownload = useBulkDownloadSelection({
    cellsRepository,
    selectedNodes: selectedNodes.map(node => {
      return {
        path: node.path,
        driveId: node.path.split('/')[0],
        isDownloadable: canPerformCellsAction({
          action: CELLS_ACTION.DOWNLOAD,
          selfUserDriveRole: node.selfUserDriveRole,
        }),
      };
    }),
    selectedCount: selectedIds.size,
    archiveParentPath: selectedNodes[0]?.path.split('/')[0] ?? '',
    canDownload: true,
    isSupportedLocation: true,
    isSelectionEnabled,
    isSelectionDisabled: false,
    translate,
    formatBytes,
    downloadBlob,
  });
  const toggleSelection = (id: string, checked: boolean): void => {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };
  const cellLabels = getCellsTableDataCellLabels(translate);

  const table = useReactTable({
    data: nodes,
    columns: getCellsTableColumns({
      cellsRepository,
      fireAndForgetInvoker,
      getDirectionFor,
      isSortingEnabled,
      onToggleSort,
      translate,
    }),
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const tableWrapperStyles = rows.length > 0 ? [wrapperStyles, wrapperWithRowsStyles] : wrapperStyles;

  return (
    <FilePreviewProvider>
      {isSelectionEnabled && selectedIds.size > 0 && (
        <>
          <div css={selectionBarContainerStyles}>
            <CellsSelectionBar
              clearLabel={translate('cells.selection.clear')}
              selectedCount={selectedIds.size}
              selectedLabel={translate('cells.selection.selectedCount', {count: selectedIds.size})}
              onClear={() => {
                selectAllCheckboxRef.current?.focus();
                return setSelectedIds(new Set());
              }}
            >
              <Button
                css={selectionActionButtonStyles}
                variant={ButtonVariant.TERTIARY}
                disabled={bulkDownload.isDisabled}
                aria-describedby={bulkDownload.unavailableReason === null ? undefined : descriptionId}
                onClick={() => {
                  return fireAndForgetInvoker.fireAndForget(bulkDownload.start);
                }}
              >
                {translate('cells.bulkDownload.button')}
              </Button>
            </CellsSelectionBar>
          </div>
          {bulkDownload.unavailableReason !== null && (
            <p id={descriptionId}>{translate(`cells.bulkDownload.unavailable.${bulkDownload.unavailableReason}`)}</p>
          )}
          {bulkDownload.statusMessage !== null && (
            <p role={bulkDownload.isFailure ? 'alert' : 'status'}>{bulkDownload.statusMessage}</p>
          )}
        </>
      )}
      <div css={tableWrapperStyles}>
        <table css={tableStyles}>
          <thead>
            {table.getHeaderGroups().map(headerGroup => {
              return (
                <tr key={headerGroup.id}>
                  {isSelectionEnabled && (
                    <th css={headerCellStyles} scope="col" style={{width: 48}}>
                      <Checkbox
                        id="global-files-select-all"
                        checkboxSize="small"
                        ref={selectAllCheckboxRef}
                        aria-label={translate('cells.selection.allItemsOnPage')}
                        checked={
                          nodes.length > 0 &&
                          nodes.every(node => {
                            return selectedIds.has(node.id);
                          })
                        }
                        onChange={event => {
                          const checked = event.currentTarget.checked;
                          setSelectedIds(
                            checked
                              ? new Set(
                                  nodes.map(node => {
                                    return node.id;
                                  }),
                                )
                              : new Set(),
                          );
                        }}
                      />
                    </th>
                  )}
                  {headerGroup.headers.map(header => {
                    return (
                      <CellsTableHeaderCell
                        key={header.id}
                        header={header}
                        getDirectionFor={getDirectionFor}
                        isSortingEnabled={isSortingEnabled}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map(row => {
                return (
                  <tr
                    key={row.id}
                    css={tableCellRow}
                    aria-selected={isSelectionEnabled ? selectedIds.has(row.original.id) : undefined}
                  >
                    {isSelectionEnabled && (
                      <td css={tableCellStyles}>
                        <CellsSelectionCheckbox
                          id={row.original.id}
                          label={translate('cells.selection.selectItem', {name: row.original.name})}
                          isChecked={selectedIds.has(row.original.id)}
                          isDisabled={false}
                          onChange={checked => {
                            return toggleSelection(row.original.id, checked);
                          }}
                        />
                      </td>
                    )}
                    {row.getVisibleCells().map(cell => {
                      return (
                        <td
                          key={cell.id}
                          css={cell.column.id === 'id' ? tableActionsCellStyles : tableCellStyles}
                          data-cell={cellLabels[cell.column.id]}
                          style={{
                            width: cell.column.id == 'name' ? undefined : cell.column.getSize(),
                          }}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
      </div>
      <CellsFilePreviewModal />
    </FilePreviewProvider>
  );
};
