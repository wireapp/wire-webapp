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

/** @vitest-environment jsdom */

import '../../../../../../../../../util/test/mock/wireEnvMock';

import '../../../../../../../../../../../test/vitest/reactTestSetup';

import type {ComponentProps} from 'react';

import {fireEvent, render, screen, type RenderResult} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {
  CELLS_SELF_USER_DRIVE_ROLE,
  CellsSelfUserDriveRoleProvider,
} from '../../../../../../../../conversation/conversationCells/common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

import {StyledApp} from '../../../../../../../../../uiKit/layout/styledApp/styledApp';
import {THEME_ID} from '../../../../../../../../../uiKit/identity/theme/theme';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../../../../../../page/testSupport/rootContextTestSupport';
import {isFileEditable} from '../../../../../../../../../util/fileTypeUtil';

import {FileAssetOptions} from './fileAssetOptions';

const renderFileAssetOptions = (
  properties: ComponentProps<typeof FileAssetOptions>,
  {isViewer = false} = {},
): RenderResult => {
  const wrapper = createRootProviderWrapperForTest(
    createRootContextValueForTest({
      translate: key => {
        return key;
      },
    }),
  );
  const role = isViewer ? CELLS_SELF_USER_DRIVE_ROLE.VIEWER : CELLS_SELF_USER_DRIVE_ROLE.EDITOR;

  return render(
    <StyledApp themeId={THEME_ID.DEFAULT}>
      {wrapper({
        children: (
          <CellsSelfUserDriveRoleProvider selfUserDriveRole={role}>
            <FileAssetOptions {...properties} />
          </CellsSelfUserDriveRoleProvider>
        ),
      })}
    </StyledApp>,
  );
};

function openFileAssetOptions(
  properties: ComponentProps<typeof FileAssetOptions>,
  options?: {isViewer?: boolean},
): void {
  renderFileAssetOptions(properties, options);
  fireEvent.keyDown(screen.getByRole('button', {name: 'cells.options.label'}), {key: 'Enter'});
}

function createDefaultProps(): ComponentProps<typeof FileAssetOptions> {
  return {
    name: 'test-document',
    extension: 'pdf',
    onOpen: vi.fn(),
    src: 'https://example.com/file.pdf',
    id: 'file-id-123',
  };
}

describe('FileAssetOptions', () => {
  it('renders the options button', () => {
    renderFileAssetOptions(createDefaultProps());
    screen.getByRole('button', {name: 'cells.options.label'});
  });

  it('hides download for a conversation viewer', () => {
    openFileAssetOptions(createDefaultProps(), {isViewer: true});

    screen.getByRole('menuitem', {name: 'cells.options.open'});
    expect(screen.queryByRole('menuitem', {name: 'cells.options.download'})).toBeNull();
  });

  describe('isFileEditable integration', () => {
    it('correctly identifies non-editable PDF files', () => {
      expect(isFileEditable('pdf')).toBe(false);
    });

    it('correctly identifies editable docx files', () => {
      expect(isFileEditable('docx')).toBe(true);
    });

    it('correctly identifies editable xlsx files', () => {
      expect(isFileEditable('xlsx')).toBe(true);
    });

    it('correctly identifies editable pptx files', () => {
      expect(isFileEditable('pptx')).toBe(true);
    });

    it('correctly identifies editable odf files', () => {
      expect(isFileEditable('odf')).toBe(true);
    });

    it('handles case-insensitive editable file extensions', () => {
      expect(isFileEditable('DOCX')).toBe(true);
    });

    it('correctly identifies non-editable image files', () => {
      expect(isFileEditable('jpg')).toBe(false);
    });

    it('correctly identifies older Office formats as editable', () => {
      expect(isFileEditable('doc')).toBe(true);
    });
  });

  describe('component behavior with different file types', () => {
    it('offers open and download for non-editable files with src', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'pdf'});

      screen.getByRole('menuitem', {name: 'cells.options.open'});
      screen.getByRole('menuitem', {name: 'cells.options.download'});
      expect(screen.queryByRole('menuitem', {name: 'cells.options.edit'})).toBeNull();
    });

    it('offers open, edit and download for editable files with src', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'docx'});

      screen.getByRole('menuitem', {name: 'cells.options.open'});
      screen.getByRole('menuitem', {name: 'cells.options.edit'});
      screen.getByRole('menuitem', {name: 'cells.options.download'});
    });

    it('offers open and edit but no download for editable files without src', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'docx', src: undefined});

      screen.getByRole('menuitem', {name: 'cells.options.open'});
      screen.getByRole('menuitem', {name: 'cells.options.edit'});
      expect(screen.queryByRole('menuitem', {name: 'cells.options.download'})).toBeNull();
    });

    it('offers only open for non-editable files without src', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'pdf', src: undefined});

      screen.getByRole('menuitem', {name: 'cells.options.open'});
      expect(screen.queryByRole('menuitem', {name: 'cells.options.edit'})).toBeNull();
      expect(screen.queryByRole('menuitem', {name: 'cells.options.download'})).toBeNull();
    });
  });

  describe('onOpen callback prop', () => {
    it('calls onOpen for the standard open action', () => {
      const properties = createDefaultProps();
      openFileAssetOptions(properties);
      fireEvent.click(screen.getByRole('menuitem', {name: 'cells.options.open'}));

      expect(properties.onOpen).toHaveBeenCalledTimes(1);
      expect(properties.onOpen).not.toHaveBeenCalledWith(true);
    });

    it('calls onOpen in edit mode for editable files', () => {
      const properties = {...createDefaultProps(), extension: 'docx'};
      openFileAssetOptions(properties);
      fireEvent.click(screen.getByRole('menuitem', {name: 'cells.options.edit'}));

      expect(properties.onOpen).toHaveBeenCalledWith(true);
    });
  });

  describe('file extension handling', () => {
    it('offers edit for lowercase editable extensions', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'docx'});
      screen.getByRole('menuitem', {name: 'cells.options.edit'});
    });

    it('offers edit for uppercase editable extensions', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'DOCX'});
      screen.getByRole('menuitem', {name: 'cells.options.edit'});
    });

    it('offers edit for mixed-case editable extensions', () => {
      openFileAssetOptions({...createDefaultProps(), extension: 'DocX'});
      screen.getByRole('menuitem', {name: 'cells.options.edit'});
    });
  });
});
