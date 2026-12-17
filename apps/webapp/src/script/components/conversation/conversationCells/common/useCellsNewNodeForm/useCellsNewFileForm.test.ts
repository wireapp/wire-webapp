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

import {useCellsNewFileForm} from './useCellsNewFileForm';
import type {CellsFileType} from './useCellsNewFileForm';

describe('useCellsNewFileForm', () => {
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
      checkFileAlreadyExists: vi.fn().mockResolvedValue(false),
      createFile: vi.fn().mockResolvedValue(undefined),
    } as unknown as Mocked<CellsRepository>;
    onSuccess = vi.fn();
  });

  type RenderUseCellsNewFileFormResult = RenderHookResult<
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
  const renderUseCellsNewFileForm = (fileType: CellsFileType = 'document'): RenderUseCellsNewFileFormResult => {
    return renderHook(() => {
      return useCellsNewFileForm({
        fileType,
        cellsRepository: mockCellsRepository,
        conversationQualifiedId: {id: 'conversation-id', domain: 'wire.com'},
        onSuccess,
        currentPath: '/wire-cells-web/path',
        isOpen: true,
        validationCopy,
      });
    });
  };

  it('adds extension and template UUID for document files', async () => {
    const {result} = renderUseCellsNewFileForm();

    act(() => {
      result.current.handleChange({currentTarget: {value: 'New file'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(mockCellsRepository.checkFileAlreadyExists).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'New file.docx',
      }),
    );
    expect(mockCellsRepository.createFile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'New file.docx',
        templateUuid: '01-Microsoft Word.docx',
      }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('uses matching extension and template UUID for spreadsheet files', async () => {
    const {result} = renderUseCellsNewFileForm('spreadsheet');

    act(() => {
      result.current.handleChange({currentTarget: {value: 'Budget'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(mockCellsRepository.createFile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Budget.xlsx',
        templateUuid: '02-Microsoft Excel.xlsx',
      }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('shows already-exists error when precheck reports a duplicate', async () => {
    mockCellsRepository.checkFileAlreadyExists.mockResolvedValueOnce(true);
    const {result} = renderUseCellsNewFileForm();

    act(() => {
      result.current.handleChange({currentTarget: {value: 'New file'}} as ChangeEvent<HTMLInputElement>);
    });

    await act(async () => {
      await result.current.handleSubmit(createEvent());
    });

    expect(result.current.error).toBe(validationCopy.alreadyExistsError);
    expect(mockCellsRepository.createFile).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
