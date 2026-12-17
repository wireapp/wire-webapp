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

import {act, renderHook} from '@testing-library/react';

import {useCellsSorting} from './useCellsSorting';
import {describe, expect, it} from 'vitest';

describe('useCellsSorting', () => {
  it('starts without a selected sort', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });

    expect(result.current.sort).toBeNull();
    expect(result.current.getDirectionFor('name')).toBeUndefined();
    expect(result.current.getDirectionFor('mtime')).toBeUndefined();
    expect(result.current.getDirectionFor('size')).toBeUndefined();
  });

  it('applies the default direction when selecting a sort field', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });

    act(() => {
      return result.current.toggleSort('name');
    });
    expect(result.current.sort).toEqual({field: 'name', direction: 'asc'});
    expect(result.current.getDirectionFor('name')).toBe('asc');

    act(() => {
      return result.current.toggleSort('mtime');
    });
    expect(result.current.sort).toEqual({field: 'mtime', direction: 'desc'});
    expect(result.current.getDirectionFor('mtime')).toBe('desc');

    act(() => {
      return result.current.toggleSort('size');
    });
    expect(result.current.sort).toEqual({field: 'size', direction: 'asc'});
    expect(result.current.getDirectionFor('size')).toBe('asc');
  });

  it('toggles the active sort field between ascending and descending', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });

    act(() => {
      return result.current.toggleSort('name');
    });
    expect(result.current.sort).toEqual({field: 'name', direction: 'asc'});

    act(() => {
      return result.current.toggleSort('name');
    });
    expect(result.current.sort).toEqual({field: 'name', direction: 'desc'});

    act(() => {
      return result.current.toggleSort('name');
    });
    expect(result.current.sort).toEqual({field: 'name', direction: 'asc'});
  });

  it('returns a direction only for the active sort field', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });

    act(() => {
      return result.current.toggleSort('mtime');
    });

    expect(result.current.getDirectionFor('name')).toBeUndefined();
    expect(result.current.getDirectionFor('mtime')).toBe('desc');
    expect(result.current.getDirectionFor('size')).toBeUndefined();
  });

  it('resets sorting to the unsorted state', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });

    act(() => {
      return result.current.toggleSort('size');
    });
    expect(result.current.sort).toEqual({field: 'size', direction: 'asc'});

    act(() => {
      return result.current.setSort(null);
    });

    expect(result.current.sort).toBeNull();
    expect(result.current.getDirectionFor('size')).toBeUndefined();
  });

  it('derives an unsorted state immediately when the sorting scope changes', () => {
    const {result, rerender} = renderHook(
      ({scopeKey}: {scopeKey: string}) => {
        return useCellsSorting(scopeKey);
      },
      {
        initialProps: {scopeKey: 'conversation-a:browse'},
      },
    );

    act(() => {
      return result.current.toggleSort('name');
    });
    expect(result.current.sort).toEqual({field: 'name', direction: 'asc'});

    rerender({scopeKey: 'conversation-a:search'});

    expect(result.current.sort).toBeNull();
    expect(result.current.getDirectionFor('name')).toBeUndefined();

    act(() => {
      return result.current.toggleSort('name');
    });

    expect(result.current.sort).toEqual({field: 'name', direction: 'asc'});

    rerender({scopeKey: 'conversation-a:browse'});
    rerender({scopeKey: 'conversation-a:search'});

    expect(result.current.sort).toBeNull();
    expect(result.current.getDirectionFor('name')).toBeUndefined();
  });

  it('supports a visual-only default sort when configured', () => {
    const {result} = renderHook(() => {
      return useCellsSorting('default', {field: 'mtime', direction: 'desc'});
    });

    expect(result.current.sort).toBeNull();
    expect(result.current.getDirectionFor('mtime')).toBe('desc');

    act(() => {
      return result.current.toggleSort('mtime');
    });

    expect(result.current.sort).toEqual({field: 'mtime', direction: 'asc'});
    expect(result.current.getDirectionFor('mtime')).toBe('asc');
  });

  it('keeps setSort stable across sort changes', () => {
    const {result} = renderHook(() => {
      return useCellsSorting();
    });
    const setSort = result.current.setSort;

    act(() => {
      return result.current.toggleSort('name');
    });

    expect(result.current.setSort).toBe(setSort);
  });
});
