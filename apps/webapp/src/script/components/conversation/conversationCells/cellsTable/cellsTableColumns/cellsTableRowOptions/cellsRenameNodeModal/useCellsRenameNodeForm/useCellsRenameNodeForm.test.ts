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

/** @vitest-environment jsdom */

import '../../../../../../../../../../test/vitest/reactTestSetup';

import {beforeEach, describe, expect, it, type Mock, type Mocked, vi} from 'vitest';

import {ChangeEvent, FormEvent} from 'react';
import {act, renderHook} from '@testing-library/react';
import {Maybe} from 'true-myth';

import {CellsRepository} from '../../../../../../../../repositories/cells/cellsRepository';
import {CellNode, CellNodeType} from '../../../../../../../../types/cellNode';
import {CELLS_SELF_USER_DRIVE_ROLE} from '../../../../../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

import {useCellsRenameForm} from './useCellsRenameNodeForm';

describe('useCellsRenameForm', () => {
  const renameNodeCopy = {
    error: 'cells.renameNodeModal.error',
    invalidCharacters: 'cells.nodeName.invalidCharactersError',
    nameRequired: 'cells.renameNodeModal.nameRequired',
  };
  let mockCellsRepository: Mocked<CellsRepository>;
  let onSuccess: Mock;

  const createNode = (overrides: Partial<CellNode> = {}): CellNode => {
    return {
      id: 'node-id',
      name: 'Folder',
      path: '/Folder',
      sizeMb: '0',
      sizeBytes: Maybe.nothing(),
      extension: '',
      uploadedAtTimestamp: 0,
      owner: 'owner-id',
      conversationName: 'Conversation',
      tags: [],
      presignedUrlExpiresAt: null,
      user: null,
      selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
      type: CellNodeType.FOLDER,
      ...overrides,
    };
  };

  const createEvent = (): FormEvent<HTMLFormElement> => {
    return {preventDefault: vi.fn()} as unknown as FormEvent<HTMLFormElement>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCellsRepository = {
      renameNode: vi.fn().mockResolvedValue(undefined),
    } as unknown as Mocked<CellsRepository>;
    onSuccess = vi.fn();
  });

  it('trims the base name and avoids trailing dots for folders', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'New Folder '}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(mockCellsRepository.renameNode).toHaveBeenCalledWith({
      currentPath: '/Folder',
      newName: 'New Folder',
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('keeps the original extension when renaming files', async () => {
    const node = createNode({name: 'Report.txt', path: '/Report.txt', type: CellNodeType.FILE, extension: 'txt'});
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'Final Report '}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(mockCellsRepository.renameNode).toHaveBeenCalledWith({
      currentPath: '/Report.txt',
      newName: 'Final Report.txt',
    });
  });

  it('shows the full dotted folder name and preserves its suffix when renamed', async () => {
    const node = createNode({name: 'folder.E', path: '/folder.E'});
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    expect(result.current.name).toBe('folder.E');
    expect(result.current.isDisabled).toBe(true);

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'renamed.E'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(mockCellsRepository.renameNode).toHaveBeenCalledWith({
      currentPath: '/folder.E',
      newName: 'renamed.E',
    });
  });

  it('disables saving when the trimmed name matches the original', () => {
    const node = createNode({name: 'Folder'});
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'Folder '}} as ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDisabled).toBe(true);
  });

  it('shows error when name contains invalid character "/"', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'New/Folder'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(result.current.error).toBe(renameNodeCopy.invalidCharacters);
    expect(mockCellsRepository.renameNode).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('allows dots when they are not at the beginning of the name', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'New.Folder'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(result.current.error).toBeNull();
    expect(mockCellsRepository.renameNode).toHaveBeenCalledWith({
      currentPath: '/Folder',
      newName: 'New.Folder',
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('shows error when the name starts with a dot', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: '.hidden'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(result.current.error).toBe(renameNodeCopy.invalidCharacters);
    expect(mockCellsRepository.renameNode).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('does not call rename when name is empty after trimming', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: '   '}} as ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDisabled).toBe(true);

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(mockCellsRepository.renameNode).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('shows error when renameNode fails', async () => {
    mockCellsRepository.renameNode.mockRejectedValueOnce(new Error('Network error'));
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'New Folder'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(result.current.error).toBe(renameNodeCopy.error);
    expect(mockCellsRepository.renameNode).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('clears name and error when handleClearName is called', () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: 'New Folder'}} as ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.name).toBe('New Folder');

    act(() => {
      result.current.handleClearName();
    });

    expect(result.current.name).toBe('');
    expect(result.current.error).toBeNull();
  });

  it('does not attempt rename when form is disabled', async () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    await act(async () => {
      await result.current.handleRename(createEvent());
    });

    expect(mockCellsRepository.renameNode).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('disables form when name is empty', () => {
    const node = createNode();
    const {result} = renderHook(() => {
      return useCellsRenameForm({node, cellsRepository: mockCellsRepository, onSuccess, renameNodeCopy});
    });

    act(() => {
      result.current.handleNameChange({currentTarget: {value: ''}} as ChangeEvent<HTMLInputElement>);
    });

    expect(result.current.isDisabled).toBe(true);
  });
});
