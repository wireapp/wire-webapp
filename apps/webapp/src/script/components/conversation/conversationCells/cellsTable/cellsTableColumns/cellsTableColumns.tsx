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

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {
  createColumnHelper,
  type ColumnDefBase,
  type StringHeaderIdentifier,
  type IdIdentifier,
  type AccessorKeyColumnDefBase,
} from '@tanstack/react-table';

import {CellsTableDateColumn} from './cellsTableDateColumn/cellsTableDateColumn';
import {CellsTableNameColumn} from './cellsTableNameColumn/cellsTableNameColumn';
import {CellsTableOwnerColumn} from './cellsTableOwnerColumn/cellsTableOwnerColumn';
import {CellsTableRowOptions} from './cellsTableRowOptions/cellsTableRowOptions';
import {CellsTableSharedColumn} from './cellsTableSharedColumn/cellsTableSharedColumn';
import {CellsTagsColumn} from './cellsTagsColumn/cellsTagsColumn';

import {QualifiedId} from '../../../../../apiClient/user/qualifiedId';
import {CellsRepository} from '../../../../../repositories/cells/cellsRepository';
import {CellNode} from '../../../../../types/cellNode';
import {CellsSelectionCheckbox} from '../../../../cells/common/cellsSelectionCheckbox/cellsSelectionCheckbox';
import {CellsSortDirection} from '../../common/cellsSortIcon/cellsSortIcon';
import {CellsTableSortableHeader} from '../../common/cellsTableSortableHeader/cellsTableSortableHeader';
import {CellsSortField} from '../../common/useCellsSorting/useCellsSorting';

const columnHelper = createColumnHelper<CellNode>();

interface CellsTableLabels {
  actions: string;
  selectAllOnPage: string;
  selectItem: (name: string) => string;
  created: string;
  name: string;
  owner: string;
  publicLink: string;
  size: string;
  tags: string;
}

export const getCellsTableDataCellLabels = (labels: CellsTableLabels): Record<string, string | undefined> => {
  return {
    name: labels.name,
    owner: labels.owner,
    publicLink: labels.publicLink,
    sizeMb: labels.size,
    tags: labels.tags,
    uploadedAtTimestamp: labels.created,
  };
};

type GetCellsTableColumnsResult = (
  | (ColumnDefBase<CellNode, unknown> & StringHeaderIdentifier)
  | (ColumnDefBase<CellNode, unknown> & IdIdentifier<CellNode, unknown>)
  | (AccessorKeyColumnDefBase<CellNode, string> & Partial<IdIdentifier<CellNode, string>>)
  | (AccessorKeyColumnDefBase<CellNode, string[]> & Partial<IdIdentifier<CellNode, string[]>>)
  | (AccessorKeyColumnDefBase<CellNode, number> & Partial<IdIdentifier<CellNode, number>>)
  | (AccessorKeyColumnDefBase<CellNode, {alreadyShared: boolean; uuid?: string; url?: string} | undefined> &
      Partial<IdIdentifier<CellNode, {alreadyShared: boolean; uuid?: string; url?: string} | undefined>>)
)[];
export const getCellsTableColumns = ({
  cellsRepository,
  fireAndForgetInvoker,
  conversationQualifiedId,
  conversationName,
  labels,
  onRefresh,
  onCloseSearchView,
  getDirectionFor,
  isSortingEnabled,
  onToggleSort,
  selectedNodeIds,
  onToggleSelection,
  onTogglePageSelection,
  isPageSelected,
  selectionEnabled,
  selectionDisabled,
}: {
  cellsRepository: CellsRepository;
  fireAndForgetInvoker: FireAndForgetInvoker;
  conversationQualifiedId: QualifiedId;
  conversationName: string;
  labels: CellsTableLabels;
  onRefresh: () => void;
  onCloseSearchView?: () => void;
  getDirectionFor: (field: CellsSortField) => CellsSortDirection | undefined;
  isSortingEnabled: boolean;
  onToggleSort: (field: CellsSortField) => void;
  selectedNodeIds: Set<string>;
  onToggleSelection: (nodeId: string, isSelected: boolean) => void;
  onTogglePageSelection: (isSelected: boolean) => void;
  isPageSelected: boolean;
  selectionEnabled: boolean;
  selectionDisabled: boolean;
}): GetCellsTableColumnsResult => {
  return [
    ...(selectionEnabled
      ? [
          columnHelper.display({
            id: 'selection',
            size: 40,
            header: () => {
              return (
                <CellsSelectionCheckbox
                  id="all-on-page"
                  label={labels.selectAllOnPage}
                  isChecked={isPageSelected}
                  isDisabled={selectionDisabled}
                  onChange={onTogglePageSelection}
                />
              );
            },
            cell: info => {
              const node = info.row.original;
              return (
                <CellsSelectionCheckbox
                  id={node.id}
                  label={labels.selectItem(node.name)}
                  isChecked={selectedNodeIds.has(node.id)}
                  isDisabled={selectionDisabled}
                  onChange={isSelected => {
                    onToggleSelection(node.id, isSelected);
                  }}
                />
              );
            },
          }),
        ]
      : []),
    columnHelper.accessor('name', {
      header: isSortingEnabled
        ? () => {
            return (
              <CellsTableSortableHeader
                label={labels.name}
                direction={getDirectionFor('name')}
                onClick={() => {
                  return onToggleSort('name');
                }}
              />
            );
          }
        : labels.name,
      cell: info => {
        return <CellsTableNameColumn node={info.row.original} onCloseSearchView={onCloseSearchView} />;
      },
    }),
    columnHelper.accessor('owner', {
      header: labels.owner,
      cell: info => {
        return (
          <CellsTableOwnerColumn
            owner={info.getValue()}
            user={info.row.original.user}
            fireAndForgetInvoker={fireAndForgetInvoker}
          />
        );
      },
      size: 170,
    }),
    columnHelper.accessor('sizeMb', {
      header: isSortingEnabled
        ? () => {
            return (
              <CellsTableSortableHeader
                label={labels.size}
                direction={getDirectionFor('size')}
                onClick={() => {
                  return onToggleSort('size');
                }}
              />
            );
          }
        : labels.size,
      cell: info => {
        return info.getValue();
      },
      size: 100,
    }),
    columnHelper.accessor('tags', {
      header: labels.tags,
      cell: info => {
        return <CellsTagsColumn tags={info.getValue()} />;
      },
      size: 120,
    }),
    columnHelper.accessor('uploadedAtTimestamp', {
      header: isSortingEnabled
        ? () => {
            return (
              <CellsTableSortableHeader
                label={labels.created}
                direction={getDirectionFor('mtime')}
                onClick={() => {
                  return onToggleSort('mtime');
                }}
              />
            );
          }
        : labels.created,
      cell: info => {
        return <CellsTableDateColumn timestamp={info.getValue()} />;
      },
      size: 125,
    }),
    columnHelper.accessor('publicLink', {
      header: labels.publicLink,
      cell: info => {
        return <CellsTableSharedColumn isShared={info.getValue()?.alreadyShared === true} />;
      },
      size: 60,
    }),
    columnHelper.accessor('id', {
      header: () => {
        return <span className="visually-hidden">{labels.actions}</span>;
      },
      size: 40,
      cell: info => {
        return (
          <CellsTableRowOptions
            node={info.row.original}
            cellsRepository={cellsRepository}
            conversationQualifiedId={conversationQualifiedId}
            conversationName={conversationName}
            onRefresh={onRefresh}
            onCloseSearchView={onCloseSearchView}
          />
        );
      },
    }),
  ];
};
