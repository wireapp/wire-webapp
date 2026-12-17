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

import {beforeEach, describe, expect, it, type Mocked, vi} from 'vitest';
import {isUndefined} from '@sindresorhus/is';
import {act, renderHook} from '@testing-library/react';
import {RestNode, RestNodeCollection} from 'cells-sdk-ts';

import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {UserRepository} from '../../../repositories/user/userRepository';
import {createExecutingFireAndForgetInvokerForTest} from '../../../commons/util/testUtils';
import type {Logger} from '../../../logger/logger';

import {useSearchCellsNodes} from './useSearchCellsNodes';

import type {GlobalDriveFiltersState} from '../../conversation/conversationCells/common/driveFilters/driveFilters';
import type {CellsSort} from '../../conversation/conversationCells/common/useCellsSorting/useCellsSorting';
import {useCellsStore} from '../common/useCellsStore/useCellsStore';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

const emptyFilters: GlobalDriveFiltersState = {
  selectedTagIds: [],
  selectedFileTypeIds: [],
  selectedCreatorIds: [],
  selectedConversationIds: [],
  isSharedViaLink: false,
};

type CellsRepositoryMock = Mocked<Pick<CellsRepository, 'searchNodes'>>;
type UserRepositoryMock = Mocked<Pick<UserRepository, 'getUsersById'>>;
type ConversationRepositoryMock = Mocked<
  Pick<ConversationRepository, 'getAllCellEnabledGroupConversations' | 'getConversationById'>
>;
type LoggerMock = Mocked<Pick<Logger, 'debug'>>;

function buildCellsRepositoryMock(searchResult: Partial<RestNodeCollection> = {}): CellsRepositoryMock {
  return {searchNodes: vi.fn().mockResolvedValue({Nodes: [], ...searchResult})};
}

function buildUserRepositoryMock(): UserRepositoryMock {
  return {getUsersById: vi.fn().mockResolvedValue([])};
}

function buildConversationRepositoryMock(): ConversationRepositoryMock {
  return {
    getAllCellEnabledGroupConversations: vi.fn().mockReturnValue([]),
    getConversationById: vi.fn().mockResolvedValue({qualifiedId: {id: 'conversation-id', domain: 'example.com'}}),
  };
}

function buildLoggerMock(): LoggerMock {
  return {debug: vi.fn()};
}

function createControllablePromise<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

function buildRestNodeStub(name: string, uuid = name): RestNode {
  return {
    Uuid: uuid,
    Path: `wire-cells-web/${name}`,
    Type: 'LEAF',
    Modified: '1',
    Size: '1',
    UserMetadata: [],
    ContextWorkspace: {Uuid: 'conversation-id@example.com', Label: 'Conversation', Slug: 'conversation'},
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

type CreateControllableDebouncedSearchStubResult = {
  create: (search: (value: string) => Promise<void>) => ((value: string) => Promise<void>) & {cancel: () => void};
  flush: () => Promise<void>;
  startPendingSearch: () => Promise<void> | undefined;
};
function createControllableDebouncedSearchStub(): CreateControllableDebouncedSearchStubResult {
  let pendingSearch: (() => Promise<void>) | undefined;

  return {
    create: (search: (value: string) => Promise<void>) => {
      const debouncedSearch = (async (value: string): Promise<void> => {
        pendingSearch = () => {
          return search(value);
        };
      }) as ((value: string) => Promise<void>) & {cancel: () => void};
      debouncedSearch.cancel = () => {
        pendingSearch = undefined;
      };
      return debouncedSearch;
    },
    flush: async () => {
      await pendingSearch?.();
      pendingSearch = undefined;
    },
    startPendingSearch: () => {
      const searchPromise = pendingSearch?.();
      pendingSearch = undefined;
      return searchPromise;
    },
  };
}

type RenderSearchHookResult = {
  rerender: (props?: unknown) => void;
  result: {
    current: {
      searchValue: string;
      pageSize: number;
      increasePageSize: () => Promise<void>;
      setPageSize: (pageSize: number) => void;
      handleSearch: (value: string) => void;
      handleReload: () => Promise<void>;
      handleClearSearch: () => Promise<void>;
    };
  };
  unmount: () => void;
  fireAndForgetInvoker: FireAndForgetInvoker;
};
function renderSearchHook({
  cellsRepository = buildCellsRepositoryMock(),
  userRepository = buildUserRepositoryMock(),
  conversationRepository = buildConversationRepositoryMock(),
  fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
  filters = emptyFilters,
  sort = null,
  createDebouncedSearch,
  logger = buildLoggerMock(),
}: {
  cellsRepository?: CellsRepositoryMock;
  userRepository?: UserRepositoryMock;
  conversationRepository?: ConversationRepositoryMock;
  fireAndForgetInvoker?: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  filters?: GlobalDriveFiltersState;
  sort?: CellsSort | null;
  createDebouncedSearch?: (
    search: (value: string) => Promise<void>,
  ) => ((value: string) => Promise<void>) & {cancel: () => void};
  logger?: LoggerMock;
} = {}): RenderSearchHookResult {
  return {
    fireAndForgetInvoker,
    ...renderHook(() => {
      return useSearchCellsNodes({
        cellsRepository: cellsRepository as unknown as CellsRepository,
        userRepository: userRepository as unknown as UserRepository,
        conversationRepository: conversationRepository as unknown as ConversationRepository,
        fireAndForgetInvoker,
        filters,
        sort,
        createDebouncedSearch,
        logger: logger as unknown as Logger,
      });
    }),
  };
}

describe('useSearchCellsNodes', () => {
  beforeEach(() => {
    useCellsStore.getState().clearAll();
  });

  it('requests global files with recency sorting by default', async () => {
    const cellsRepository = buildCellsRepositoryMock();
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
      expect.objectContaining({
        query: '*',
        sortBy: 'mtime',
        sortDirection: 'desc',
        type: 'file',
      }),
    );
  });

  it('requests global files with the selected sort instead of the default', async () => {
    const cellsRepository = buildCellsRepositoryMock();
    const {fireAndForgetInvoker} = renderSearchHook({
      cellsRepository,
      sort: {field: 'name', direction: 'asc'},
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
      expect.objectContaining({
        sortBy: 'name',
        sortDirection: 'asc',
        type: 'file',
      }),
    );
  });

  it('keeps browse results when clearing a scheduled search before it runs', async () => {
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi
        .fn()
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('initial-file.pdf')]})
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('browse-file.pdf')]})
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('stale-file.pdf')]}),
    };
    const debouncedSearchStub = createControllableDebouncedSearchStub();
    const {fireAndForgetInvoker, result} = renderSearchHook({
      cellsRepository,
      createDebouncedSearch: debouncedSearchStub.create,
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    await act(async () => {
      result.current.handleSearch('stale-query');
      await result.current.handleClearSearch();
      await debouncedSearchStub.flush();
    });

    expect(result.current.searchValue).toBe('');
    expect(
      useCellsStore.getState().nodes.map(node => {
        return node.name;
      }),
    ).toEqual(['browse-file.pdf']);
    expect(useCellsStore.getState().status).toBe('success');
  });

  it('keeps reload results when reloading before a scheduled search runs', async () => {
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi
        .fn()
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('initial-file.pdf')]})
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('reload-file.pdf')]})
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('stale-file.pdf')]}),
    };
    const debouncedSearchStub = createControllableDebouncedSearchStub();
    const {fireAndForgetInvoker, result} = renderSearchHook({
      cellsRepository,
      createDebouncedSearch: debouncedSearchStub.create,
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    await act(async () => {
      result.current.handleSearch('stale-query');
      await flushMicrotasks();
      await result.current.handleReload();
      await debouncedSearchStub.flush();
    });

    expect(
      useCellsStore.getState().nodes.map(node => {
        return node.name;
      }),
    ).toEqual(['reload-file.pdf']);
    expect(cellsRepository.searchNodes).toHaveBeenCalledTimes(2);
  });

  it('keeps browse results when clearing an in-flight search before it resolves', async () => {
    const staleSearch = createControllablePromise<RestNodeCollection>();
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi
        .fn()
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('initial-file.pdf')]})
        .mockReturnValueOnce(staleSearch.promise)
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('browse-file.pdf')]}),
    };
    const debouncedSearchStub = createControllableDebouncedSearchStub();
    const {fireAndForgetInvoker, result} = renderSearchHook({
      cellsRepository,
      createDebouncedSearch: debouncedSearchStub.create,
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    await act(async () => {
      result.current.handleSearch('stale-query');
      debouncedSearchStub.startPendingSearch();
      await flushMicrotasks();
      await result.current.handleClearSearch();
    });

    await act(async () => {
      staleSearch.resolve({Nodes: [buildRestNodeStub('stale-file.pdf')]});
      await flushMicrotasks();
    });

    expect(
      useCellsStore.getState().nodes.map(node => {
        return node.name;
      }),
    ).toEqual(['browse-file.pdf']);
    expect(useCellsStore.getState().status).toBe('success');
  });

  it('does not replace files set after unmount when the pending request resolves', async () => {
    const requestAfterUnmount = createControllablePromise<RestNodeCollection>();
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi
        .fn()
        .mockResolvedValueOnce({Nodes: [buildRestNodeStub('current-file.pdf')]})
        .mockReturnValueOnce(requestAfterUnmount.promise),
    };
    const {fireAndForgetInvoker, result, unmount} = renderSearchHook({cellsRepository});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    let reloadPromise: Promise<void> = Promise.resolve();
    act(() => {
      reloadPromise = result.current.handleReload();
    });
    unmount();

    await act(async () => {
      requestAfterUnmount.resolve({Nodes: [buildRestNodeStub('unmounted-file.pdf')]});
      await reloadPromise;
      await flushMicrotasks();
    });

    expect(useCellsStore.getState().nodes).toEqual([]);
    expect(useCellsStore.getState().status).toBe('loading');
  });

  it('keeps results from the newer request when the older request resolves last', async () => {
    const staleSearch = createControllablePromise<RestNodeCollection>();
    const currentSearch = createControllablePromise<RestNodeCollection>();
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi.fn().mockReturnValueOnce(staleSearch.promise).mockReturnValue(currentSearch.promise),
    };
    const logger = buildLoggerMock();

    const {fireAndForgetInvoker, result} = renderSearchHook({cellsRepository, logger});

    let currentSearchPromise: Promise<void> | undefined;
    act(() => {
      currentSearchPromise = result.current.handleReload();
    });

    if (isUndefined(currentSearchPromise)) {
      throw new Error('The current search promise was not created');
    }
    const currentSearchRequestPromise = currentSearchPromise;

    await act(async () => {
      currentSearch.resolve({Nodes: [buildRestNodeStub('current-file.pdf')]});
      await currentSearchRequestPromise;
      await flushMicrotasks();
    });

    staleSearch.resolve({Nodes: [buildRestNodeStub('stale-file.pdf')]});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(logger.debug).toHaveBeenCalledWith('Ignoring stale request version:', {requestVersion: 1});
    expect(
      useCellsStore.getState().nodes.map(node => {
        return node.name;
      }),
    ).toEqual(['current-file.pdf']);
  });

  it('keeps newer results when an older request rejects last', async () => {
    const staleSearch = createControllablePromise<RestNodeCollection>();
    const currentSearch = createControllablePromise<RestNodeCollection>();
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi.fn().mockReturnValueOnce(staleSearch.promise).mockReturnValue(currentSearch.promise),
    };
    const {fireAndForgetInvoker, result} = renderSearchHook({cellsRepository});

    let currentSearchPromise: Promise<void> | undefined;
    act(() => {
      currentSearchPromise = result.current.handleReload();
    });

    if (isUndefined(currentSearchPromise)) {
      throw new Error('The current search promise was not created');
    }
    const currentSearchRequestPromise = currentSearchPromise;

    await act(async () => {
      currentSearch.resolve({Nodes: [buildRestNodeStub('current-file.pdf')]});
      await currentSearchRequestPromise;
      staleSearch.reject(new Error('stale request failed'));
      await fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(
      useCellsStore.getState().nodes.map(node => {
        return node.name;
      }),
    ).toEqual(['current-file.pdf']);
    expect(useCellsStore.getState().status).toBe('success');
  });

  it('shows an error and clears results when the current request fails for a Cells participant', async () => {
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi.fn().mockRejectedValue(new Error('request failed')),
    };
    const conversationRepository: ConversationRepositoryMock = {
      ...buildConversationRepositoryMock(),
      getAllCellEnabledGroupConversations: vi.fn().mockReturnValue([{}]),
    };
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository, conversationRepository});

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useCellsStore.getState().nodes).toEqual([]);
    expect(useCellsStore.getState().pagination).toBeNull();
    expect(useCellsStore.getState().status).toBe('error');
  });

  it('treats a current request failure as an empty result when the user has no Cells conversations', async () => {
    const cellsRepository: CellsRepositoryMock = {
      searchNodes: vi.fn().mockRejectedValue(new Error('request failed')),
    };
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository});

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useCellsStore.getState().nodes).toEqual([]);
    expect(useCellsStore.getState().pagination).toBeNull();
    expect(useCellsStore.getState().status).toBe('success');
  });
});
