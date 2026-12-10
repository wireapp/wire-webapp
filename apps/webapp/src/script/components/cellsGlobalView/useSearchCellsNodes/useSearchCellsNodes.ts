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

import {useCallback, useEffect, useRef, useState} from 'react';

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNonEmptyString} from '@sindresorhus/is';
import {useDebouncedCallback} from 'use-debounce';

import {getConversationsFromNodes} from './getConversationsFromNodes';
import {getUsersFromNodes} from './getUsersFromNodes';

import type {Logger} from '../../../logger/logger';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {UserRepository} from '../../../repositories/user/userRepository';
import {getLogger} from '../../../util/logger';
import {transformCellsNodes} from '../../cells/common/transformCellsNodes/transformCellsNodes';
import {
  GlobalDriveFiltersState,
  toGlobalDriveSearchParams,
} from '../../conversation/conversationCells/common/driveFilters/driveFilters';
import {CellsSort} from '../../conversation/conversationCells/common/useCellsSorting/useCellsSorting';
import {createRequestVersionGate} from '../../conversation/conversationCells/useConversationSearch/requestVersionGate';
import {useCellsStore, Status} from '../common/useCellsStore/useCellsStore';
import {transformCellsPagination} from '../transformCellsPagination/transformCellsPagination';

type DebouncedSearch = ((value: string) => Promise<void>) & {cancel: () => void};

type CreateDebouncedSearch = (search: (value: string) => Promise<void>, debounceTime: number) => DebouncedSearch;

interface UseSearchCellsNodesProps {
  cellsRepository: CellsRepository;
  userRepository: UserRepository;
  conversationRepository: ConversationRepository;
  fireAndForgetInvoker: FireAndForgetInvoker;
  filters: GlobalDriveFiltersState;
  sort: CellsSort | null;
  selfUserTeamId?: string;
  createDebouncedSearch?: CreateDebouncedSearch;
  logger?: Logger;
}

type SearchNodesProperties = {
  query: string;
  status: Status;
  limit?: number;
};

type UseSearchCellsNodesResult = {
  searchValue: string;
  pageSize: number;
  increasePageSize: () => Promise<void>;
  setPageSize: (pageSize: number) => void;
  handleSearch: (value: string) => void;
  handleReload: () => Promise<void>;
  handleClearSearch: () => Promise<void>;
};

const PAGE_INITIAL_SIZE = 30;
const PAGE_SIZE_INCREMENT = 20;
const DEBOUNCE_TIME = 300;
const FETCH_ALL_QUERY = '*';
const defaultLogger = getLogger('useSearchCellsNodes');

export const useSearchCellsNodes = (properties: UseSearchCellsNodesProps): UseSearchCellsNodesResult => {
  const {
    cellsRepository,
    userRepository,
    conversationRepository,
    fireAndForgetInvoker,
    filters,
    sort,
    selfUserTeamId,
    createDebouncedSearch,
    logger = defaultLogger,
  } = properties;
  const {setNodes, setStatus, setPagination, clearAll} = useCellsStore();

  const [searchValue, setSearchValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState(PAGE_INITIAL_SIZE);
  const isInitialLoad = useRef(true);
  const shouldPerformFullReload = useRef(true);
  const requestVersionGate = useRef(createRequestVersionGate());

  const searchNodes = useCallback(
    async (properties: SearchNodesProperties): Promise<void> => {
      const {query, status, limit = pageSize} = properties;
      const requestVersion = requestVersionGate.current.next();
      const shouldIgnoreStaleRequest = (): boolean => {
        const isStaleRequest = requestVersionGate.current.isStale(requestVersion);
        if (isStaleRequest) {
          logger.debug('Ignoring stale request version:', {requestVersion});
        }
        return isStaleRequest;
      };

      try {
        setStatus(status);

        const searchParams = toGlobalDriveSearchParams(filters);

        const result = await cellsRepository.searchNodes({
          query,
          limit,
          ...searchParams,
          sortBy: sort?.field ?? 'mtime',
          sortDirection: sort?.direction ?? 'desc',
          type: 'file',
        });

        if (shouldIgnoreStaleRequest()) {
          return;
        }

        const [users, conversations] = await Promise.all([
          getUsersFromNodes({
            nodes: result.Nodes ?? [],
            userRepository,
          }),
          getConversationsFromNodes({
            nodes: result.Nodes ?? [],
            conversationRepository,
          }),
        ]);

        if (shouldIgnoreStaleRequest()) {
          return;
        }

        // filter out draft nodes from results
        const filteredNodes =
          result.Nodes?.filter(node => {
            return node.IsDraft !== true;
          }) ?? [];

        const transformedNodes = transformCellsNodes({
          nodes: filteredNodes,
          users,
          conversations,
          selfUserTeamId,
        });

        setNodes(transformedNodes);
        if (result.Pagination !== undefined) {
          setPagination(transformCellsPagination(result.Pagination));
        } else {
          setPagination(null);
        }

        if (isInitialLoad.current) {
          isInitialLoad.current = false;
        }

        setStatus('success');
      } catch {
        if (shouldIgnoreStaleRequest()) {
          return;
        }

        // If the user isn't part of any cells-enabled conversations, the user will not exist in Cells database
        // the search will return a 401 error
        const hasCellsConversations = conversationRepository.getAllCellEnabledGroupConversations().length > 0;
        if (!hasCellsConversations) {
          setStatus('success');
        } else {
          setStatus('error');
        }
        setNodes([]);
        setPagination(null);
      }
    },
    // cellsRepository is not a dependency because it's a singleton
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageSize, setNodes, setPagination, setStatus, filters, sort, logger, selfUserTeamId],
  );

  const runDebouncedSearch = useCallback(
    async (value: string): Promise<void> => {
      shouldPerformFullReload.current = false;
      setSearchQuery(value);
      await searchNodes({query: value, status: 'loading'});
      shouldPerformFullReload.current = true;
    },
    [searchNodes],
  );
  const defaultSearchNodesDebounced = useDebouncedCallback(runDebouncedSearch, DEBOUNCE_TIME);
  const searchNodesDebounced =
    createDebouncedSearch?.(runDebouncedSearch, DEBOUNCE_TIME) ?? defaultSearchNodesDebounced;
  const searchNodesDebouncedRef = useRef(searchNodesDebounced);
  searchNodesDebouncedRef.current = searchNodesDebounced;

  const handleSearch = (value: string): void => {
    if (!isNonEmptyString(value)) {
      fireAndForgetInvoker.fireAndForget(handleClearSearch);
      return;
    }
    setPageSize(PAGE_INITIAL_SIZE);
    setSearchValue(value);
    fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
      await searchNodesDebouncedRef.current(value);
    });
  };

  const handleClearSearch = async (): Promise<void> => {
    searchNodesDebouncedRef.current.cancel();
    setPageSize(PAGE_INITIAL_SIZE);
    setSearchValue('');
    setSearchQuery('');
    await searchNodes({query: FETCH_ALL_QUERY, status: 'loading'});
  };

  const handleReload = async (): Promise<void> => {
    searchNodesDebouncedRef.current.cancel();
    setStatus('loading');
    clearAll();
    await searchNodes({query: searchQuery.length > 0 ? searchQuery : FETCH_ALL_QUERY, status: 'loading'});
  };

  const increasePageSize = useCallback(async (): Promise<void> => {
    shouldPerformFullReload.current = false;
    setStatus('fetchingMore');
    setPageSize(pageSize + PAGE_SIZE_INCREMENT);
    await searchNodes({
      query: searchQuery.length > 0 ? searchQuery : FETCH_ALL_QUERY,
      status: 'fetchingMore',
      limit: pageSize + PAGE_SIZE_INCREMENT,
    });
    shouldPerformFullReload.current = true;
  }, [pageSize, searchNodes, searchQuery, setStatus]);

  useEffect(() => {
    if (isInitialLoad.current || shouldPerformFullReload.current) {
      fireAndForgetInvoker.fireAndForget(async (): Promise<void> => {
        await searchNodes({query: searchQuery.length > 0 ? searchQuery : FETCH_ALL_QUERY, status: 'loading'});
      });
    }
  }, [fireAndForgetInvoker, searchNodes, searchQuery]);

  // This cleanup models hook ownership ending. Do not depend on changing callbacks,
  // otherwise ordinary rerenders would invalidate valid in-flight requests.
  useEffect(() => {
    const versionGate = requestVersionGate.current;

    return () => {
      // Read from the ref during cleanup so we cancel the latest debounced search,
      // not the one captured when this mount-only effect was created.
      searchNodesDebouncedRef.current.cancel();
      versionGate.invalidate();
    };
  }, []);

  return {
    searchValue,
    pageSize,
    increasePageSize,
    setPageSize,
    handleSearch,
    handleReload,
    handleClearSearch,
  };
};
