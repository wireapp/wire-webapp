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

import '../../../../../test/vitest/reactActTestSetup';

import {ReactElement} from 'react';

import {cleanup, render, screen, fireEvent, type RenderResult} from '@testing-library/react';

import {RootProvider} from '../../../page/rootProvider';
import {translateForTest} from '../../../util/test/translateForTest';
import {createRootContextValueForTest} from '../../../page/testSupport/rootContextTestSupport';

import {FileHistoryHeader} from './fileHistoryHeader';
import {useFileHistoryModal} from './hooks/useFileHistoryModal';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

function renderWithRootProvider(element: ReactElement): RenderResult {
  return render(
    <RootProvider value={createRootContextValueForTest({translate: translateForTest})}>{element}</RootProvider>,
  );
}

describe('FileHistoryHeader', () => {
  beforeEach(() => {
    useFileHistoryModal.getState().showModal('test-uuid');
  });

  afterEach(() => {
    cleanup();
    useFileHistoryModal.getState().hideModal();
  });

  it('should render the header with title', () => {
    renderWithRootProvider(<FileHistoryHeader />);

    expect(screen.getByText('cells.versionHistory.title').textContent).toBe('cells.versionHistory.title');
  });

  it('should render file information when provided', () => {
    const fileInfo = {
      name: 'test-document.pdf',
      extension: 'pdf',
    };

    renderWithRootProvider(<FileHistoryHeader file={fileInfo} />);

    expect(screen.getByText(fileInfo.name).textContent).toBe(fileInfo.name);
  });

  it('should render loader when file info is not provided', () => {
    renderWithRootProvider(<FileHistoryHeader />);

    // FileLoader renders a loading state
    expect(screen.queryByText('test-document.pdf')).toBeNull();
  });

  it('should call hideModal when close button is clicked', () => {
    renderWithRootProvider(<FileHistoryHeader />);

    const closeButton = screen.getByRole('button', {name: 'cells.versionHistory.closeAriaLabel'});
    fireEvent.click(closeButton);

    expect(useFileHistoryModal.getState().isOpen).toBe(false);
    expect(useFileHistoryModal.getState().nodeUuid).toBeUndefined();
  });

  it('should have proper data attribute on close button', () => {
    renderWithRootProvider(<FileHistoryHeader />);

    const closeButton = screen.getByRole('button', {name: 'cells.versionHistory.closeAriaLabel'});
    expect(closeButton.getAttribute('data-uie-name')).toBe('do-close-file-history');
  });
});
