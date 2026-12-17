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

import '../../../../../../../test/vitest/reactTestSetup';

import {ChangeEvent, FormEvent, type MouseEvent} from 'react';
import {act, renderHook, type RenderHookResult} from '@testing-library/react';

import {beforeEach, describe, expect, it, type Mock, type Mocked, vi} from 'vitest';

import type {CellsRepository} from '../../../../../repositories/cells/cellsRepository';

import {useCellsNewFolderForm} from './useCellsNewFolderForm';

describe('useCellsNewFolderForm', () => {
  const validationCopy = {
    genericError: 'cells.newItemMenuModalForm.genericError',
    alreadyExistsError: 'cells.newItemMenuModalForm.alreadyExistsError',
    invalidCharactersError: 'cells.nodeName.invalidCharactersError',
    maxLengthError: 'cells.newItemMenuModalForm.maxLengthError',
    nameRequired: 'cells.newItemMenuModalForm.nameRequired',
  };
  let mockCellsRepository: Mocked<CellsRepository>;
  let onSuccess: Mock;

  const createEvent = (): FormEvent<HTMLFormElement> => {
    return {preventDefault: vi.fn()} as unknown as FormEvent<HTMLFormElement>;
  };

  beforeEach(() => {
    mockCellsRepository = {
      createFolder: vi.fn().mockResolvedValue(undefined),
      createFile: vi.fn().mockResolvedValue(undefined),
    } as unknown as Mocked<CellsRepository>;
    onSuccess = vi.fn();
  });

  type RenderUseCellsNewFolderFormResult = RenderHookResult<
    {
      name: string;
      error: string | null;
      isSubmitting: boolean;
      handleSubmit: (formEvent: FormEvent<HTMLFormElement> | MouseEvent<HTMLButtonElement>) => Promise<void>;
      handleChange: (event: ChangeEvent<HTMLInputElement>) => void;
      handleClear: () => void;
    },
    unknown
  >;
  const renderUseCellsNewFolderForm = (): RenderUseCellsNewFolderFormResult => {
    return renderHook(() => {
      return useCellsNewFolderForm({
        cellsRepository: mockCellsRepository,
        conversationQualifiedId: {id: 'conversation-id', domain: 'wire.com'},
        onSuccess,
        currentPath: '/wire-cells-web/path',
        isOpen: true,
        validationCopy,
      });
    });
  };

  it('uses createFolder repository method and never calls createFile', async () => {
    const {result} = renderUseCellsNewFolderForm();

    act(() => {
      result.current.handleChange({currentTarget: {value: 'New folder'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(mockCellsRepository.createFolder).toHaveBeenCalledTimes(1);
    expect(mockCellsRepository.createFile).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('shows an error and does not call onSuccess when folder creation fails', async () => {
    mockCellsRepository.createFolder.mockRejectedValue(new Error('create failed'));
    const {result} = renderUseCellsNewFolderForm();

    act(() => {
      result.current.handleChange({currentTarget: {value: 'New folder'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(result.current.error).toBe(validationCopy.genericError);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('preserves provided folder name and does not append file metadata', async () => {
    const {result} = renderUseCellsNewFolderForm();

    act(() => {
      result.current.handleChange({currentTarget: {value: 'Project.docx'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(mockCellsRepository.createFolder).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Project.docx',
      }),
    );
  });
});
