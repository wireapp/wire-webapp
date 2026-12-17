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

import '../../../../../test/vitest/reactTestSetup';

import {describe, expect, it, vi} from 'vitest';
import {renderHook} from '@testing-library/react';

import type {SharedDriveUploadController} from './sharedDriveUploadController';
import {SharedDriveUploadProvider, useSharedDriveUploadController} from './sharedDriveUploadContext';

const controller = {} as SharedDriveUploadController;

describe('useSharedDriveUploadController', () => {
  it('returns the controller supplied by the nearest provider', () => {
    const {result} = renderHook(
      () => {
        return useSharedDriveUploadController();
      },
      {
        wrapper: ({children}) => {
          return <SharedDriveUploadProvider controller={controller}>{children}</SharedDriveUploadProvider>;
        },
      },
    );

    expect(result.current).toBe(controller);
  });

  it('fails when used outside a provider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {
      return undefined;
    });

    expect(() => {
      return renderHook(() => {
        return useSharedDriveUploadController();
      });
    }).toThrow('useSharedDriveUploadController must be used within a SharedDriveUploadProvider');

    consoleError.mockRestore();
  });
});
