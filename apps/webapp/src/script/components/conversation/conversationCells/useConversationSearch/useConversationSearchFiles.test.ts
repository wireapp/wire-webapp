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

import '../../../../../../test/vitest/reactTestSetup';

import {beforeEach, describe, expect, it, type Mocked, vi} from 'vitest';
import {act, renderHook, waitFor} from '@testing-library/react';
import {RestNode, RestNodeCollection} from 'cells-sdk-ts';
import {Maybe} from 'true-myth';

import {CellsRepository} from '../../../../repositories/cells/cellsRepository';
import {UserRepository} from '../../../../repositories/user/userRepository';
import {createExecutingFireAndForgetInvokerForTest} from '../../../../commons/util/testUtils';
import {CellNode, CellNodeType} from '../../../../types/cellNode';
import {CELLS_SELF_USER_DRIVE_ROLE} from '../common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';

import {useConversationSearchFiles} from './useConversationSearchFiles';

import type {ConversationDriveFiltersState} from '../common/driveFilters/driveFilters';
import type {CellsSort} from '../common/useCellsSorting/useCellsSorting';
import {useCellsStore} from '../common/useCellsStore/useCellsStore';
import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';

const CONV_ID = 'conv-abc';
const DOMAIN = 'staging.zinfra.io';
const QUALIFIED_ID = {id: CONV_ID, domain: DOMAIN};

const emptyFilters: ConversationDriveFiltersState = {
  selectedTagIds: [],
  selectedFileTypeIds: [],
  selectedCreatorIds: [],
  isSharedViaLink: false,
};

const staleFolderNode: CellNode = {
  id: 'folder-id',
  name: 'Arjita',
  path: `${CONV_ID}@${DOMAIN}/Arjita`,
  type: CellNodeType.FOLDER,
  extension: '',
  sizeMb: '-',
  sizeBytes: Maybe.nothing(),
  uploadedAtTimestamp: 0,
  owner: '',
  conversationName: '',
  tags: [],
  presignedUrlExpiresAt: null,
  user: null,
  selfUserDriveRole: CELLS_SELF_USER_DRIVE_ROLE.EDITOR,
};

function createRestNode(name: string, uuid = name): RestNode {
  return {Path: `${CONV_ID}@${DOMAIN}/${name}`, Type: 'LEAF', Uuid: uuid};
}

type FakeCellsRepository = Mocked<Pick<CellsRepository, 'searchNodes'>>;
type FakeUserRepository = Mocked<Pick<UserRepository, 'getUsersById'>>;

function createFakeCellsRepository(searchResult: Partial<RestNodeCollection> = {}): FakeCellsRepository {
  return {searchNodes: vi.fn().mockResolvedValue({Nodes: [], ...searchResult})};
}

function createFakeUserRepository(): FakeUserRepository {
  return {getUsersById: vi.fn().mockResolvedValue([])};
}

function createDeferred<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

type RenderSearchHookResult = {
  rerender: (props?: unknown) => void;
  result: {
    current: {
      searchValue: string;
      handleSearch: (value: string) => void;
      handleReload: () => Promise<void>;
      handleClearSearch: ({
        preserveFilters,
        preserveInputValue,
      }?: {
        preserveFilters?: boolean;
        preserveInputValue?: boolean;
      }) => void;
      loadMore: (offset: number) => Promise<void>;
    };
  };
  unmount: () => void;
  fireAndForgetInvoker: FireAndForgetInvoker;
  onClear: () => void;
};
function renderSearchHook({
  cellsRepository = createFakeCellsRepository(),
  userRepository = createFakeUserRepository(),
  enabled = true,
  onClear = vi.fn(),
  fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest(),
  filters = emptyFilters,
  sort = null,
}: {
  cellsRepository?: FakeCellsRepository;
  userRepository?: FakeUserRepository;
  enabled?: boolean;
  onClear?: () => void;
  fireAndForgetInvoker?: ReturnType<typeof createExecutingFireAndForgetInvokerForTest>;
  filters?: ConversationDriveFiltersState;
  sort?: CellsSort | null;
} = {}): RenderSearchHookResult {
  return {
    fireAndForgetInvoker,
    onClear,
    ...renderHook(() => {
      return useConversationSearchFiles({
        cellsRepository: cellsRepository as unknown as CellsRepository,
        userRepository: userRepository as unknown as UserRepository,
        conversationQualifiedId: QUALIFIED_ID,
        enabled,
        fireAndForgetInvoker,
        filters,
        onClear,
        sort,
      });
    }),
  };
}

describe('useConversationSearchFiles', () => {
  beforeEach(() => {
    useCellsStore.getState().clearAll({conversationId: CONV_ID});
    window.location.hash = `/conversation/${CONV_ID}/${DOMAIN}/files`;
  });

  it('fires an initial fetch when enabled', async () => {
    const {fireAndForgetInvoker} = renderSearchHook();
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useCellsStore.getState().status).toBe('success');
  });

  it('does not fetch when disabled', async () => {
    const cellsRepository = createFakeCellsRepository();
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository, enabled: false});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).not.toHaveBeenCalled();
  });

  it('uses the current folder as the search root when opening search from inside a folder', async () => {
    window.location.hash = `#/conversation/${CONV_ID}/${DOMAIN}/files/MyFolder`;
    const cellsRepository = createFakeCellsRepository();
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `${CONV_ID}@${DOMAIN}/MyFolder`,
        recursive: false,
        deleted: false,
        sortBy: undefined,
        sortDirection: undefined,
      }),
    );
  });

  it('reloads the empty search view when the selected sort changes', async () => {
    const cellsRepository = createFakeCellsRepository();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {rerender} = renderHook(
      ({sort}: {sort: CellsSort | null}) => {
        return useConversationSearchFiles({
          cellsRepository: cellsRepository as unknown as CellsRepository,
          userRepository: createFakeUserRepository() as unknown as UserRepository,
          conversationQualifiedId: QUALIFIED_ID,
          enabled: true,
          fireAndForgetInvoker,
          filters: emptyFilters,
          onClear: vi.fn(),
          sort,
        });
      },
      {initialProps: {sort: null}},
    );

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });
    const searchCallCountBeforeSorting = cellsRepository.searchNodes.mock.calls.length;

    act(() => {
      return rerender({sort: {field: 'size', direction: 'asc'}});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledTimes(searchCallCountBeforeSorting + 1);
    expect(cellsRepository.searchNodes).toHaveBeenNthCalledWith(
      searchCallCountBeforeSorting + 1,
      expect.objectContaining({
        query: '',
        recursive: false,
        sortBy: 'size',
        sortDirection: 'asc',
      }),
    );
  });

  it('loads recycle-bin contents when opening search from the recycle bin', async () => {
    window.location.hash = `#/conversation/${CONV_ID}/${DOMAIN}/files/recycle_bin`;
    const cellsRepository = createFakeCellsRepository();
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `${CONV_ID}@${DOMAIN}`,
        recursive: false,
        deleted: true,
      }),
    );
  });

  it('requests deleted nodes when searching inside a nested recycle-bin path', async () => {
    window.location.hash = `#/conversation/${CONV_ID}/${DOMAIN}/files/recycle_bin/folder`;
    const cellsRepository = createFakeCellsRepository();
    const {fireAndForgetInvoker} = renderSearchHook({cellsRepository});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(expect.objectContaining({deleted: true}));
  });

  it('clears the previous browse rows as soon as search opens', async () => {
    const search = createDeferred<RestNodeCollection>();
    const cellsRepository = {searchNodes: vi.fn().mockReturnValue(search.promise)} as FakeCellsRepository;
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    act(() => {
      useCellsStore.getState().setNodes({
        conversationId: CONV_ID,
        nodes: [staleFolderNode],
      });
      useCellsStore.getState().setStatus('success');
    });

    renderSearchHook({cellsRepository, fireAndForgetInvoker});

    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})).toEqual([]);
    expect(useCellsStore.getState().status).toBe('loading');

    act(() => {
      search.resolve({Nodes: []});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });
  });

  it('shows loading when reloading search results', async () => {
    const reloadSearch = createDeferred<RestNodeCollection>();
    const cellsRepository = createFakeCellsRepository();
    cellsRepository.searchNodes.mockResolvedValueOnce({Nodes: []});
    cellsRepository.searchNodes.mockReturnValueOnce(reloadSearch.promise);
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    const {result} = renderSearchHook({cellsRepository, fireAndForgetInvoker});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      useCellsStore.getState().setStatus('success');
    });

    let reloadPromise: Promise<void> = Promise.resolve();
    act(() => {
      reloadPromise = result.current.handleReload();
    });

    expect(useCellsStore.getState().status).toBe('loading');

    act(() => {
      reloadSearch.resolve({Nodes: []});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });
    await reloadPromise;
  });

  it('does not write to the store when disabled mid-flight', async () => {
    const search = createDeferred<RestNodeCollection>();
    const cellsRepository = {searchNodes: vi.fn().mockReturnValue(search.promise)} as FakeCellsRepository;
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    const {rerender} = renderHook(
      ({enabled}: {enabled: boolean}) => {
        return useConversationSearchFiles({
          cellsRepository: cellsRepository as unknown as CellsRepository,
          userRepository: createFakeUserRepository() as unknown as UserRepository,
          conversationQualifiedId: QUALIFIED_ID,
          enabled,
          fireAndForgetInvoker,
          filters: emptyFilters,
          onClear: vi.fn(),
          sort: null,
        });
      },
      {initialProps: {enabled: true}},
    );

    act(() => {
      return rerender({enabled: false});
    });

    act(() => {
      search.resolve({Nodes: [{Path: `${CONV_ID}@${DOMAIN}/stale-file.txt`, Type: 'LEAF', Uuid: 'uuid-1'}]});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})).toHaveLength(0);
  });

  it('searches recursively within the current folder when the user types a query', async () => {
    window.location.hash = `#/conversation/${CONV_ID}/${DOMAIN}/files/Arjita`;
    const cellsRepository = createFakeCellsRepository();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {result} = renderSearchHook({cellsRepository, fireAndForgetInvoker});

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      return result.current.handleSearch('doc');
    });

    await waitFor(() => {
      return expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
        expect.objectContaining({
          query: 'doc',
          recursive: true,
          path: `${CONV_ID}@${DOMAIN}/Arjita`,
          sortBy: 'mtime',
          sortDirection: 'desc',
        }),
      );
    });
  });

  it('searches recursively when an active filter is applied without a text query', async () => {
    const cellsRepository = createFakeCellsRepository();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();

    renderSearchHook({
      cellsRepository,
      fireAndForgetInvoker,
      filters: {
        ...emptyFilters,
        selectedFileTypeIds: ['pictures'],
      },
    });

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
      expect.objectContaining({
        recursive: true,
        sortBy: 'mtime',
        sortDirection: 'desc',
      }),
    );
  });

  it('lets the selected sort override the active search default', async () => {
    const cellsRepository = createFakeCellsRepository();
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {result} = renderSearchHook({
      cellsRepository,
      fireAndForgetInvoker,
      sort: {field: 'name', direction: 'asc'},
    });

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      return result.current.handleSearch('doc');
    });

    await waitFor(() => {
      return expect(cellsRepository.searchNodes).toHaveBeenCalledWith(
        expect.objectContaining({
          query: 'doc',
          recursive: true,
          sortBy: 'name',
          sortDirection: 'asc',
        }),
      );
    });
  });

  it('reloads the unfiltered search list when all filters are cleared with no query', async () => {
    const onClear = vi.fn();
    const cellsRepository = createFakeCellsRepository({
      Nodes: [createRestNode('all-files.pdf')],
    });
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {rerender} = renderHook(
      ({filters}: {filters: ConversationDriveFiltersState}) => {
        return useConversationSearchFiles({
          cellsRepository: cellsRepository as unknown as CellsRepository,
          userRepository: createFakeUserRepository() as unknown as UserRepository,
          conversationQualifiedId: QUALIFIED_ID,
          enabled: true,
          fireAndForgetInvoker,
          filters,
          onClear,
          sort: null,
        });
      },
      {
        initialProps: {
          filters: {
            ...emptyFilters,
            selectedFileTypeIds: ['pictures'],
          },
        },
      },
    );

    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    const searchCallCountBeforeClearingFilters = cellsRepository.searchNodes.mock.calls.length;

    act(() => {
      return rerender({filters: emptyFilters});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledTimes(searchCallCountBeforeClearingFilters + 1);
    expect(cellsRepository.searchNodes).toHaveBeenNthCalledWith(
      searchCallCountBeforeClearingFilters + 1,
      expect.objectContaining({query: '', recursive: false}),
    );
    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})[0]?.name).toBe('all-files.pdf');
    expect(onClear).not.toHaveBeenCalled();
  });

  it('reloads the unfiltered search list when the search input is emptied while search is open', async () => {
    const onClear = vi.fn();
    const cellsRepository = createFakeCellsRepository({
      Nodes: [createRestNode('all-files.pdf')],
    });
    const {result, fireAndForgetInvoker} = renderSearchHook({cellsRepository, onClear});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      return result.current.handleSearch('test');
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    const searchCallCountBeforeClearingInput = cellsRepository.searchNodes.mock.calls.length;

    act(() => {
      return result.current.handleSearch('');
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(cellsRepository.searchNodes).toHaveBeenCalledTimes(searchCallCountBeforeClearingInput + 1);
    expect(cellsRepository.searchNodes).toHaveBeenNthCalledWith(
      searchCallCountBeforeClearingInput + 1,
      expect.objectContaining({query: '', recursive: false}),
    );
    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})[0]?.name).toBe('all-files.pdf');
    expect(onClear).not.toHaveBeenCalled();
  });

  it('clears search-owned rows before handing control back to browse mode', async () => {
    const onClear = vi.fn();
    const {result, fireAndForgetInvoker} = renderSearchHook({onClear});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      useCellsStore.getState().setNodes({
        conversationId: CONV_ID,
        nodes: [staleFolderNode],
      });
      useCellsStore.getState().setStatus('success');
    });

    act(() => {
      return result.current.handleClearSearch({preserveFilters: false});
    });

    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})).toEqual([]);
    expect(useCellsStore.getState().getPagination({conversationId: CONV_ID})).toBeNull();
    expect(onClear).toHaveBeenCalled();
  });

  it('does not write stale search results after the search input is cleared', async () => {
    const staleSearch = createDeferred<RestNodeCollection>();
    const cellsRepository = createFakeCellsRepository();
    cellsRepository.searchNodes.mockImplementation(({query}) => {
      if (query === 'stale') {
        return staleSearch.promise;
      }
      return Promise.resolve({Nodes: []});
    });
    const fireAndForgetInvoker = createExecutingFireAndForgetInvokerForTest();
    const {result} = renderSearchHook({cellsRepository, fireAndForgetInvoker});
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    act(() => {
      return result.current.handleSearch('stale');
    });
    await waitFor(() => {
      return expect(cellsRepository.searchNodes).toHaveBeenCalledWith(expect.objectContaining({query: 'stale'}));
    });

    act(() => {
      return result.current.handleSearch('');
    });

    act(() => {
      staleSearch.resolve({Nodes: [createRestNode('stale-file.txt')]});
    });
    await act(() => {
      return fireAndForgetInvoker.waitUntilAllSettled();
    });

    expect(useCellsStore.getState().getNodes({conversationId: CONV_ID})).toEqual([]);
  });
});
