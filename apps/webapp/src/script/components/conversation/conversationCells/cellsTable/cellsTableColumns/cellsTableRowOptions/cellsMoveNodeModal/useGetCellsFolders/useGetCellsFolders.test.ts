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

import '../../../../../../../../../../test/vitest/reactActTestSetup';

import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {act, cleanup, renderHook, waitFor, type RenderHookResult} from '@testing-library/react';
import {createDeterministicClock} from '@enormora/clock/deterministic-clock';
import {RestNode} from 'cells-sdk-ts';

import {createExecutingFireAndForgetInvokerForTest} from '../../../../../../../../commons/util/testUtils';
import {CellNode} from '../../../../../../../../types/cellNode';

import {useGetCellsFolders} from './useGetCellsFolders';

type ConversationQualifiedIdForTest = {
  id: string;
  domain: string;
};

describe('useGetCellsFolders', () => {
  let nodeToMove: CellNode;
  let conversationQualifiedId: ConversationQualifiedIdForTest;
  let folderNode: RestNode;
  let cellsRepository: {getAllNodes: Mock};
  let clock: ReturnType<typeof createDeterministicClock>;
  let fireAndForgetInvoker: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;

  beforeEach(() => {
    nodeToMove = {path: 'wire-cells-web/source'} as CellNode;
    conversationQualifiedId = {id: 'conversation-id', domain: 'wire.com'};
    folderNode = {
      Type: 'COLLECTION',
      Uuid: 'folder-id',
      Path: 'wire-cells-web/destination',
    } as RestNode;
    cellsRepository = {
      getAllNodes: vi.fn().mockResolvedValue({Nodes: [folderNode]}),
    };
    clock = createDeterministicClock({initialUnixEpochMicroseconds: 0n});
    fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
  });

  afterEach(async () => {
    await act(async () => {
      await fireAndForgetInvoker.waitUntilAllSettled();
    });
    cleanup();
  });

  type RenderUseGetCellsFoldersOptions = {
    conversationQualifiedId: ConversationQualifiedIdForTest;
  };
  type RenderUseGetCellsFoldersResult = RenderHookResult<
    ReturnType<typeof useGetCellsFolders>,
    RenderUseGetCellsFoldersOptions
  >;
  const renderUseGetCellsFolders = (
    qualifiedId: RenderUseGetCellsFoldersOptions['conversationQualifiedId'] = conversationQualifiedId,
  ): RenderUseGetCellsFoldersResult => {
    return renderHook(
      (options: RenderUseGetCellsFoldersOptions) => {
        const {conversationQualifiedId} = options;

        return useGetCellsFolders({
          nodeToMove,
          cellsRepository: cellsRepository as never,
          conversationQualifiedId,
          currentPath: 'wire-cells-web',
          enabled: true,
          fireAndForgetInvoker,
          clock,
        });
      },
      {initialProps: {conversationQualifiedId: qualifiedId}},
    );
  };

  it('loads destination folders and excludes the folder being moved', async () => {
    const {result} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    expect(result.current.folders).toEqual([
      {id: 'folder-id', name: 'destination', path: 'wire-cells-web/destination'},
    ]);
    expect(cellsRepository.getAllNodes).toHaveBeenCalledWith({
      path: 'conversation-id@wire.com/wire-cells-web',
      type: 'folder',
    });
  });

  it('does not refetch when the qualified ID object changes but its values do not', async () => {
    const {result, rerender} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });
    expect(cellsRepository.getAllNodes).toHaveBeenCalledTimes(1);

    rerender({conversationQualifiedId: {...conversationQualifiedId}});

    expect(cellsRepository.getAllNodes).toHaveBeenCalledTimes(1);
  });

  it('refetches when the qualified conversation ID changes', async () => {
    const {result, rerender} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    rerender({conversationQualifiedId: {id: 'another-conversation', domain: 'wire.com'}});

    await waitFor(() => {
      expect(cellsRepository.getAllNodes).toHaveBeenCalledTimes(2);
    });
    expect(cellsRepository.getAllNodes).toHaveBeenLastCalledWith({
      path: 'another-conversation@wire.com/wire-cells-web',
      type: 'folder',
    });
  });

  it('reports loading until an empty result resolves, then exposes the empty state', async () => {
    const request = Promise.withResolvers<{Nodes: RestNode[]}>();
    cellsRepository.getAllNodes.mockReturnValue(request.promise);
    const {result} = renderUseGetCellsFolders();

    try {
      await waitFor(() => {
        expect(result.current.status).toBe('loading');
      });
      expect(result.current.shouldShowLoadingSpinner).toBe(true);
    } finally {
      await act(async () => {
        request.resolve({Nodes: []});
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });
    expect(result.current.folders).toEqual([]);
    expect(result.current.shouldShowLoadingSpinner).toBe(false);
  });

  it('shows the spinner only after a refresh stays loading for the configured delay', async () => {
    const {result} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });
    expect(result.current.shouldShowLoadingSpinner).toBe(false);

    act(() => {
      clock.advanceByMilliseconds(1000);
    });
    expect(result.current.shouldShowLoadingSpinner).toBe(false);

    const refreshRequest = Promise.withResolvers<{Nodes: RestNode[]}>();
    cellsRepository.getAllNodes.mockReturnValueOnce(refreshRequest.promise);
    let refreshPromise: Promise<void> | undefined;
    act(() => {
      refreshPromise = result.current.refresh();
    });

    try {
      expect(result.current.status).toBe('loading');
      expect(result.current.shouldShowLoadingSpinner).toBe(false);

      act(() => {
        clock.advanceByMilliseconds(999);
      });
      expect(result.current.shouldShowLoadingSpinner).toBe(false);

      act(() => {
        clock.advanceByMilliseconds(1);
      });
      expect(result.current.shouldShowLoadingSpinner).toBe(true);
    } finally {
      await act(async () => {
        refreshRequest.resolve({Nodes: []});
        await refreshPromise;
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }
    expect(result.current.status).toBe('success');
    expect(result.current.shouldShowLoadingSpinner).toBe(false);
  });

  it('ignores stale folder responses when refreshes resolve out of order', async () => {
    const {result} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('success');
    });

    const staleFolder = {
      Type: 'COLLECTION',
      Uuid: 'stale-folder',
      Path: 'wire-cells-web/stale',
    } as RestNode;
    const latestFolder = {
      Type: 'COLLECTION',
      Uuid: 'latest-folder',
      Path: 'wire-cells-web/latest',
    } as RestNode;
    const staleResponse = Promise.withResolvers<{Nodes: RestNode[]}>();
    const latestResponse = Promise.withResolvers<{Nodes: RestNode[]}>();
    cellsRepository.getAllNodes.mockReturnValueOnce(staleResponse.promise).mockReturnValueOnce(latestResponse.promise);

    let staleRequest: Promise<void> | undefined;
    let latestRequest: Promise<void> | undefined;
    act(() => {
      staleRequest = result.current.refresh();
    });
    act(() => {
      latestRequest = result.current.refresh();
    });

    try {
      await act(async () => {
        latestResponse.resolve({Nodes: [latestFolder]});
        await latestRequest;
      });
      expect(result.current.folders).toEqual([{id: 'latest-folder', name: 'latest', path: 'wire-cells-web/latest'}]);

      await act(async () => {
        staleResponse.resolve({Nodes: [staleFolder]});
        await staleRequest;
      });
    } finally {
      await act(async () => {
        latestResponse.resolve({Nodes: [latestFolder]});
        staleResponse.resolve({Nodes: [staleFolder]});
        await latestRequest;
        await staleRequest;
        await fireAndForgetInvoker.waitUntilAllSettled();
      });
    }
    expect(result.current.status).toBe('success');
    expect(result.current.folders).toEqual([{id: 'latest-folder', name: 'latest', path: 'wire-cells-web/latest'}]);
  });

  it('reports a load error without exposing stale folders', async () => {
    cellsRepository.getAllNodes.mockRejectedValue(new Error('folder load failed'));
    const {result} = renderUseGetCellsFolders();

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });

    expect(result.current.folders).toEqual([]);
    expect(result.current.shouldShowLoadingSpinner).toBe(false);
  });
});
