/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import '../../../../../../test/vitest/reactCleanupTestSetup';

import '../../../../../../test/vitest/webappLegacyTestSetup';

import {act, renderHook} from '@testing-library/react';
import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import '../../../../../../test/runnerFixtures/useFilePaste.mocks';

import * as checkFileSharingPermissionModule from '../../../conversation/utils/checkFileSharingPermission';
import type {Translate} from '../../../../util/localizerUtil/translationTypes';
import * as TimeUtil from '../../../../util/timeUtil';

import {useFilePaste} from './useFilePaste';

describe('useFilePaste', () => {
  const mockOnFilePasted = vi.fn();
  const mockDate = new Date('2024-01-01');
  const mockFormattedDate = '1 Jan 2024, 12:00';
  // After sanitization, commas and colons are replaced with hyphens
  const sanitizedFormattedDate = '1 Jan 2024-12-00';
  const translate: Translate = (key, replacements) => {
    if (key === 'conversationSendPastedFile' && replacements !== undefined && replacements.date) {
      return `Pasted file from ${replacements.date}`;
    }
    return key;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (TimeUtil.formatLocale as Mock<typeof TimeUtil.formatLocale>).mockReturnValue(mockFormattedDate);
  });

  it('handles file paste event', () => {
    renderHook(() => {
      return useFilePaste({
        onFilePasted: mockOnFilePasted,
        translate,
      });
    });

    const file = new File(['test content'], 'test.txt', {type: 'text/plain', lastModified: mockDate.getTime()});
    const clipboardEvent = new MockClipboardEvent([file]);

    act(() => {
      document.dispatchEvent(clipboardEvent);
    });

    expect(mockOnFilePasted).toHaveBeenCalled();
    const calledWithFile = mockOnFilePasted.mock.calls[0][0];
    expect(calledWithFile instanceof File).toBe(true);
    expect(calledWithFile.name).toBe(`Pasted file from ${sanitizedFormattedDate}.txt`);
    expect(checkFileSharingPermissionModule.checkFileSharingPermission).toHaveBeenCalled();
  });

  it('ignores paste events with text/plain content', () => {
    renderHook(() => {
      return useFilePaste({
        onFilePasted: mockOnFilePasted,
        translate,
      });
    });

    const clipboardEvent = new MockClipboardEvent([], ['text/plain']);

    act(() => {
      document.dispatchEvent(clipboardEvent);
    });

    expect(mockOnFilePasted).not.toHaveBeenCalled();
    expect(checkFileSharingPermissionModule.checkFileSharingPermission).not.toHaveBeenCalled();
  });

  it('does nothing when no files are pasted', () => {
    renderHook(() => {
      return useFilePaste({
        onFilePasted: mockOnFilePasted,
        translate,
      });
    });

    const clipboardEvent = new MockClipboardEvent([]);

    act(() => {
      document.dispatchEvent(clipboardEvent);
    });

    expect(mockOnFilePasted).not.toHaveBeenCalled();
  });
});

/**
 * Mock implementation of the browser's DataTransfer API
 *
 * Why do we need this?
 * 1. The tests provide a DataTransfer fixture for jsdom
 * 2. When files are pasted in a real browser, they come as a ClipboardEvent
 *    containing a DataTransfer object with:
 *    - files: List of pasted files
 *    - types: Content types being pasted (e.g., 'text/plain', 'Files')
 * 3. Our hook checks these properties to:
 *    - Filter out text-only pastes
 *    - Handle pasted files
 *
 * This mock allows us to simulate file paste events as they would occur in a real browser.
 */
class MockDataTransfer implements Partial<DataTransfer> {
  readonly files: FileList;
  readonly types: string[];
  readonly items: DataTransferItemList;
  readonly dropEffect: 'none' = 'none';
  readonly effectAllowed: 'none' = 'none';

  constructor(files: File[] = []) {
    this.files = {
      ...files,
      length: files.length,
      item: (index: number) => {
        return files[index] || null;
      },
      [Symbol.iterator]: function* () {
        for (let i = 0; i < files.length; i++) {
          yield files[i];
        }
      },
    } as unknown as FileList;
    this.types = [];
    this.items = {
      length: 0,
      add: vi.fn(),
      clear: vi.fn(),
      remove: vi.fn(),
    } as unknown as DataTransferItemList;
  }

  clearData(): void {}
  getData(): string {
    return '';
  }
  setData(): boolean {
    return false;
  }
  setDragImage(): void {}
}

class MockClipboardEvent extends Event {
  readonly clipboardData: DataTransfer;
  constructor(files: File[] = [], types: string[] = []) {
    super('paste');
    const dataTransfer = new MockDataTransfer(files);
    Object.defineProperty(dataTransfer, 'types', {
      value: types,
      enumerable: true,
    });
    this.clipboardData = dataTransfer;
  }
}

global.DataTransfer = MockDataTransfer as unknown as typeof DataTransfer;
global.ClipboardEvent = MockClipboardEvent as unknown as typeof ClipboardEvent;
