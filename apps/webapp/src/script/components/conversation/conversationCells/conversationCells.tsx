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

import {memo, useCallback, useEffect, useRef, useState} from 'react';

import {isNonEmptyArray} from '@sindresorhus/is';
import {task} from 'true-myth';

import {CellsHeader} from './cellsHeader/cellsHeader';
import {CellsLoader} from './cellsLoader/cellsLoader';
import {CellsPagination} from './cellsPagination/cellsPagination';
import {CellsStateInfo} from './cellsStateInfo/cellsStateInfo';
import {CellsTable} from './cellsTable/cellsTable';
import {
  CellsSelfUserDriveRoleProvider,
  getSelfUserDriveRole,
} from './common/cellsSelfUserDriveRole/cellsSelfUserDriveRoleContext';
import {getCellsApiPath} from './common/getCellsApiPath/getCellsApiPath';
import {getCellsFilesPath} from './common/getCellsFilesPath/getCellsFilesPath';
import {getConversationCellsNodesForTeamAccess} from './common/getConversationCellsNodesForTeamAccess';
import {getLoadMoreOffset} from './common/loadMorePagination/loadMorePagination';
import {openBreadcrumb} from './common/openBreadcrumb/openBreadcrumb';
import {
  isInRecycleBin as isCurrentPathInRecycleBin,
  isRootRecycleBinPath,
  RECYCLE_BIN_PATH,
} from './common/recycleBin/recycleBin';
import {refreshWithMissingBinFolderRecovery} from './common/recycleBin/refreshWithMissingBinFolderRecovery';
import {useCellsSorting} from './common/useCellsSorting/useCellsSorting';
import {useCellsStore} from './common/useCellsStore/useCellsStore';
import {useConversationDriveFilters} from './common/useConversationDriveFilters/useConversationDriveFilters';
import {
  loadMoreErrorMessageStyles,
  loadMoreErrorWrapperStyles,
  loadMoreWrapperStyles,
  wrapperStyles,
} from './conversationCells.styles';
import {type SharedDriveDropRejection, getSharedDriveDropRejectionFeedback} from './sharedDriveDrop';
import {SharedDriveDropzone} from './sharedDriveDropzone';
import {useSharedDriveUploadController} from './sharedDriveUploadContext';
import {SharedDriveUploadInput} from './sharedDriveUploadInput';
import {useCellsPagination} from './useCellsPagination/useCellsPagination';
import {useConversationSearchFiles} from './useConversationSearch/useConversationSearchFiles';
import {useGetAllCellsNodes} from './useGetAllCellsNodes/useGetAllCellsNodes';
import {useOnPresignedUrlExpired} from './useOnPresignedUrlExpired/useOnPresignedUrlExpired';
import {useRefreshCellsState} from './useRefreshCellsState/useRefreshCellsState';
import {useSharedDriveFileDrop} from './useSharedDriveFileDrop';

import {CONVERSATION_CELLS_STATE} from '../../../apiClient/conversation/conversation';
import {Config} from '../../../config';
import {useApplicationContext} from '../../../page/rootProvider';
import {CellsRepository} from '../../../repositories/cells/cellsRepository';
import {ConversationRepository} from '../../../repositories/conversation/conversationRepository';
import {Conversation} from '../../../repositories/entity/conversation';
import {UserRepository} from '../../../repositories/user/userRepository';
import {Button, ButtonVariant} from '../../../uiKit/inputs/button/button';
import {useKoSubscribableChildren} from '../../../util/componentUtil';
import {allowsAllFiles, hasAllowedExtension} from '../../../util/fileTypeUtil';
import {showFileDropzoneErrorModal} from '../useFilesUploadDropzone/showFileDropzoneErrorModal/showFileDropzoneErrorModal';

interface ConversationCellsProps {
  cellsRepository: CellsRepository;
  userRepository: UserRepository;
  activeConversation: Conversation;
  conversationRepository: ConversationRepository;
  isSearchViewOpen: boolean;
  onOpenSearchView: () => void;
  onCloseSearchView: () => void;
  isFileUploadAllowed: boolean;
  showViewerPermission: boolean;
  isDriveOffboardingEnabled: boolean;
}

export const ConversationCells = memo(
  ({
    cellsRepository,
    userRepository,
    activeConversation,
    conversationRepository,
    isSearchViewOpen,
    onOpenSearchView,
    onCloseSearchView,
    isFileUploadAllowed,
    showViewerPermission,
    isDriveOffboardingEnabled,
  }: ConversationCellsProps) => {
    const {fireAndForgetInvoker, translate} = useApplicationContext();
    const sharedDriveUploadController = useSharedDriveUploadController();
    const uploadInput = useRef<HTMLInputElement>(null);
    const folderUploadInput = useRef<HTMLInputElement>(null);
    const [activeFolderDropTargetName, setActiveFolderDropTargetName] = useState<string | null>(null);
    const [folderDropResetKey, setFolderDropResetKey] = useState(0);
    const [selectionBarAnchor, setSelectionBarAnchor] = useState<HTMLDivElement | null>(null);
    const [emptyBinSelectionResetKey, setEmptyBinSelectionResetKey] = useState(0);
    const [isEmptyBinInProgress, setIsEmptyBinInProgress] = useState(false);
    const onUploadFiles = (): void | undefined => {
      return uploadInput.current?.click();
    };
    const onUploadFolder = (): void | undefined => {
      return folderUploadInput.current?.click();
    };
    const {
      cellsState: initialCellState,
      name,
      selfUser,
    } = useKoSubscribableChildren(activeConversation, ['cellsState', 'name', 'selfUser']);

    const {getNodes, status: nodesStatus, getPagination, error: storeError, clearAll} = useCellsStore();

    const conversationId = activeConversation.id;
    const conversationQualifiedId = activeConversation.qualifiedId;

    const {cellsState, isRefreshing} = useRefreshCellsState({
      initialCellState,
      conversationRepository,
      conversationQualifiedId,
      fireAndForgetInvoker,
    });

    const isCellsStateReady = cellsState === CONVERSATION_CELLS_STATE.READY;
    const isCellsStatePending = cellsState === CONVERSATION_CELLS_STATE.PENDING;
    const isInRecycleBin = isCurrentPathInRecycleBin();
    const isSearchMode = isSearchViewOpen && !isInRecycleBin;

    const sortScopeKey = `${conversationId}:${isSearchMode ? 'search' : 'browse'}`;
    const {sort, setSort, getDirectionFor, toggleSort} = useCellsSorting(sortScopeKey);

    const {refresh, setOffset} = useGetAllCellsNodes({
      cellsRepository,
      conversationQualifiedId,
      //Without this, the browse hook's hashchange handler would compete with
      // (and flap against) search results.
      enabled: isCellsStateReady && !isSearchMode,
      fireAndForgetInvoker,
      userRepository,
      sort,
    });

    const {filters, filterState, clearAllFilters} = useConversationDriveFilters({
      cellsRepository,
      conversationRepository,
      fireAndForgetInvoker,
      translate,
    });

    const {
      searchValue,
      handleSearch,
      handleReload,
      handleClearSearch: clearSearch,
      loadMore: loadMoreSearchResults,
    } = useConversationSearchFiles({
      cellsRepository,
      conversationQualifiedId,
      enabled: isCellsStateReady && isSearchMode,
      fireAndForgetInvoker,
      userRepository,
      filters: filterState,
      onClear: refresh,
      sort,
    });

    // Search view open ⇒ load-more UI + search-hook data; closed ⇒ page-nav UI + browse-hook data.
    // The mode is owned by the view, not by whether the user has typed/filtered yet.
    const wasSearchViewOpen = useRef(isSearchMode);

    const handleClearSearch = useCallback((): void => {
      clearSearch();
    }, [clearSearch]);

    useEffect(() => {
      if (wasSearchViewOpen.current && !isSearchMode) {
        // Search view just closed — reset any active search/filter and restore the
        // browse-mode dataset (handled by clearSearch's onClear callback → refresh).
        clearAll({conversationId});
        clearAllFilters();
        clearSearch({preserveFilters: false});
      }
      wasSearchViewOpen.current = isSearchMode;
    }, [clearAll, clearAllFilters, clearSearch, conversationId, isSearchMode]);

    // Navigating into a folder or the recycle bin happens via the URL hash without
    // remounting; reset the sort on those transitions too.
    useEffect(() => {
      const closeSearchInRecycleBin = (): void => {
        if (isSearchViewOpen && isCurrentPathInRecycleBin()) {
          onCloseSearchView();
        }
      };
      const handleHashChange = (): void => {
        setSort(null);
        closeSearchInRecycleBin();
      };

      closeSearchInRecycleBin();
      window.addEventListener('hashchange', handleHashChange);
      return () => {
        return window.removeEventListener('hashchange', handleHashChange);
      };
    }, [isSearchViewOpen, onCloseSearchView, setSort]);

    const handleRefresh = useCallback((): void => {
      if (isSearchMode) {
        fireAndForgetInvoker.fireAndForget(handleReload);
        return;
      }

      fireAndForgetInvoker.fireAndForget(refresh);
    }, [fireAndForgetInvoker, handleReload, isSearchMode, refresh]);

    const handleEmptyBinSubmitted = useCallback((): void => {
      setEmptyBinSelectionResetKey(currentKey => {
        return currentKey + 1;
      });
    }, []);

    const handleRefreshAndReportSuccess = useCallback(async (): Promise<boolean> => {
      const refreshResult = await task.tryOrElse(
        error => {
          console.error(error);
          return error;
        },
        () => {
          return refreshWithMissingBinFolderRecovery({
            refresh: () => {
              return refresh({preserveStatusOnError: true});
            },
            isInBinSubfolder: () => {
              return isCurrentPathInRecycleBin() && !isRootRecycleBinPath();
            },
            navigateToBinRoot: () => {
              openBreadcrumb({conversationQualifiedId, path: RECYCLE_BIN_PATH});
            },
          });
        },
      );
      return refreshResult.isOk && refreshResult.value;
    }, [conversationQualifiedId, refresh]);

    const handleRefreshAfterBulkMoveToBinOutcome = useCallback(async (): Promise<boolean> => {
      const [sourceResult, binResult] = await Promise.all([
        task.tryOrElse(
          error => {
            return error;
          },
          () => {
            return refresh({preserveStatusOnError: true});
          },
        ),
        task.tryOrElse(
          error => {
            return error;
          },
          () => {
            return cellsRepository.getAllNodes({
              path: getCellsApiPath({conversationQualifiedId, currentPath: RECYCLE_BIN_PATH}),
              deleted: true,
            });
          },
        ),
      ]);
      return sourceResult.isOk && sourceResult.value && binResult.isOk;
    }, [cellsRepository, conversationQualifiedId, refresh]);

    const sharedDriveUploadPath = getCellsApiPath({conversationQualifiedId, currentPath: getCellsFilesPath()});
    const sharedDriveConversationQualifiedId = `${conversationQualifiedId.id}@${conversationQualifiedId.domain}`;

    useEffect(() => {
      sharedDriveUploadController.updateRefresh(sharedDriveConversationQualifiedId, handleRefresh);
    }, [handleRefresh, sharedDriveConversationQualifiedId, sharedDriveUploadController]);
    const canUploadToSharedDrive = isFileUploadAllowed && !showViewerPermission;
    const maxSharedDriveUploadFileSize = Config.getConfig().MAXIMUM_ASSET_FILE_SIZE_CELLS;
    const handleSharedDriveUploadRejection = useCallback(
      (rejection: SharedDriveDropRejection): void => {
        const feedback = getSharedDriveDropRejectionFeedback(rejection, translate, maxSharedDriveUploadFileSize);

        showFileDropzoneErrorModal({...feedback, translate});
      },
      [maxSharedDriveUploadFileSize, translate],
    );
    const handleSharedDriveDropReadError = (): void => {
      return handleSharedDriveUploadRejection({reason: 'readFailed', invalidFiles: []});
    };
    const handleDroppedFiles = useSharedDriveFileDrop({
      conversationQualifiedId: sharedDriveConversationQualifiedId,
      fireAndForgetInvoker,
      isInRecycleBin,
      isUploadFilesEnabled: canUploadToSharedDrive,
      onRefresh: handleRefresh,
      sharedDriveUploadController,
      translate,
      uploadPath: sharedDriveUploadPath,
    });
    const sharedDriveUploadInputDependencies = {
      fireAndForgetInvoker,
      onRefresh: handleRefresh,
      onReject: handleSharedDriveUploadRejection,
      isUploadFilesEnabled: canUploadToSharedDrive,
      isInRecycleBin,
      maxFileSize: maxSharedDriveUploadFileSize,
      isAcceptedFile: (file: File) => {
        return allowsAllFiles() || hasAllowedExtension(file.name);
      },
      sharedDriveUploadController,
      uploadPath: sharedDriveUploadPath,
      conversationQualifiedId: sharedDriveConversationQualifiedId,
    };

    const resetSharedDriveDropState = useCallback((): void => {
      setActiveFolderDropTargetName(null);
      setFolderDropResetKey(key => {
        return key + 1;
      });
    }, []);

    const handleDropFilesToFolder = useCallback(
      (files: readonly File[], targetUploadPath: string): void => {
        handleDroppedFiles(files, targetUploadPath);
        resetSharedDriveDropState();
      },
      [handleDroppedFiles, resetSharedDriveDropState],
    );

    const nodes = getNodes({conversationId});
    const pagination = getPagination({conversationId});
    const loadMoreOffset = getLoadMoreOffset(pagination);

    const {goToPage, getPaginationProps} = useCellsPagination({
      pagination,
      conversationId,
      setOffset,
      currentNodesCount: nodes.length,
    });

    const handleLoadMore = useCallback(async (): Promise<void> => {
      await loadMoreOffset.match({
        Just: offset => {
          return loadMoreSearchResults(offset);
        },
        Nothing: () => {
          return Promise.resolve();
        },
      });
    }, [loadMoreOffset, loadMoreSearchResults]);

    const handleSearchViewClosure = isSearchMode ? onCloseSearchView : undefined;

    useOnPresignedUrlExpired({conversationId, refreshCallback: handleRefresh});

    const isLoading = nodesStatus === 'loading';
    const isFetchingMore = nodesStatus === 'fetchingMore';
    const isError = nodesStatus === 'error';
    const isSuccess = nodesStatus === 'success';

    const hasNodes = isNonEmptyArray(nodes);
    const emptyView = !isError && !hasNodes && isCellsStateReady;

    const isLoadingVisible = isLoading && isCellsStateReady;
    const isFetchingMoreVisible = isFetchingMore && isCellsStateReady && hasNodes;
    const isNoNodesVisible = !isLoading && !isFetchingMore && emptyView && !isInRecycleBin;
    const isEmptyRecycleBin = isInRecycleBin && emptyView && !isLoading && !isFetchingMore;
    const isEmptySearchResultsVisible = isSearchMode && isNoNodesVisible;
    const isTableVisible =
      (isSuccess || isLoading || isFetchingMore) && isCellsStateReady && !isEmptySearchResultsVisible;
    const hasMorePages = loadMoreOffset.isJust;
    const hasAppendError = isSuccess && hasNodes && storeError !== null;

    const isPaginationVisible = !isSearchMode && !emptyView;
    const isLoadMoreVisible =
      isSearchMode && !isLoading && !isFetchingMore && !emptyView && isSuccess && hasMorePages && !hasAppendError;
    const isLoadMoreErrorVisible = isSearchMode && hasAppendError && hasMorePages;
    const selfUserDriveRole = getSelfUserDriveRole({
      conversationTeamId: activeConversation.teamId,
      selfUserTeamId: selfUser?.teamId,
      isCellsEnabledForTeam: !isDriveOffboardingEnabled,
    });
    const displayedNodes = getConversationCellsNodesForTeamAccess(nodes, isDriveOffboardingEnabled);

    return (
      <CellsSelfUserDriveRoleProvider selfUserDriveRole={selfUserDriveRole}>
        <SharedDriveDropzone
          dragStateResetKey={folderDropResetKey}
          isEnabled={isCellsStateReady && !isInRecycleBin}
          isFileDropAllowed={canUploadToSharedDrive}
          isOverlaySuppressed={activeFolderDropTargetName !== null}
          onDragStateReset={resetSharedDriveDropState}
          onDropFiles={handleDroppedFiles}
          onDropReadError={handleSharedDriveDropReadError}
        >
          <div css={wrapperStyles}>
            <SharedDriveUploadInput ref={uploadInput} {...sharedDriveUploadInputDependencies} selectionMode="files" />
            <SharedDriveUploadInput
              ref={folderUploadInput}
              {...sharedDriveUploadInputDependencies}
              selectionMode="folder"
            />
            <CellsHeader
              onRefresh={handleRefresh}
              onRefreshAfterEmptyBinOutcome={handleRefreshAndReportSuccess}
              onEmptyBinSubmitted={handleEmptyBinSubmitted}
              onEmptyBinInProgressChange={setIsEmptyBinInProgress}
              getCurrentCellsPath={getCellsFilesPath}
              conversationName={name}
              conversationQualifiedId={conversationQualifiedId}
              cellsRepository={cellsRepository}
              isSearchViewOpen={isSearchMode}
              isInRecycleBin={isInRecycleBin}
              onOpenSearchView={onOpenSearchView}
              searchValue={searchValue}
              onSearchChange={handleSearch}
              onSearchClear={handleClearSearch}
              onUploadFiles={onUploadFiles}
              onUploadFolder={onUploadFolder}
              isUploadFilesEnabled={canUploadToSharedDrive}
              filters={filters}
              showViewerPermission={showViewerPermission}
              onSelectionBarAnchorChange={setSelectionBarAnchor}
            />
            {isTableVisible && (
              <CellsTable
                nodes={isLoading ? [] : displayedNodes}
                isNodesLoading={isLoading}
                cellsRepository={cellsRepository}
                conversation={activeConversation}
                conversationQualifiedId={conversationQualifiedId}
                conversationName={name}
                onRefresh={handleRefresh}
                onRefreshAndReportSuccess={handleRefreshAndReportSuccess}
                onRefreshAfterBulkMoveToBinOutcome={handleRefreshAfterBulkMoveToBinOutcome}
                // opening a folder must close search view and open the browse view
                // with that folder (and breadcrumbs)
                onCloseSearchView={handleSearchViewClosure}
                folderDropResetKey={folderDropResetKey}
                getDirectionFor={getDirectionFor}
                isSortingEnabled={!isInRecycleBin}
                onToggleSort={toggleSort}
                selectionEnabled={!isSearchMode && !isEmptyBinInProgress}
                selectionScopeKey={`${conversationId}:${getCellsFilesPath()}:${isInRecycleBin ? 'bin' : 'files'}:${emptyBinSelectionResetKey}`}
                selectionBarAnchor={selectionBarAnchor}
                onFolderDropTargetChange={setActiveFolderDropTargetName}
                onDropFilesToFolder={!isInRecycleBin && canUploadToSharedDrive ? handleDropFilesToFolder : undefined}
                onDropReadError={handleSharedDriveDropReadError}
              />
            )}
            {isCellsStatePending && !isRefreshing && (
              <CellsStateInfo
                heading={translate('cells.pending.heading')}
                description={translate('cells.pending.description')}
              />
            )}
            {isNoNodesVisible && !isEmptySearchResultsVisible && (
              <CellsStateInfo
                heading={translate('cells.noNodes.heading')}
                description={translate('cells.noNodes.description')}
              />
            )}
            {isEmptySearchResultsVisible && (
              <CellsStateInfo
                variant="search"
                heading={translate('cells.emptySearchResults.heading')}
                description={translate('cells.emptySearchResults.description')}
              />
            )}
            {isEmptyRecycleBin && <CellsStateInfo description={translate('cells.emptyRecycleBin.description')} />}
            {(isLoadingVisible || isRefreshing || isFetchingMoreVisible) && <CellsLoader />}
            {isError && (
              <CellsStateInfo
                heading={translate('cells.error.heading')}
                description={translate('cells.error.description')}
              />
            )}
            {isPaginationVisible && <CellsPagination {...getPaginationProps()} goToPage={goToPage} />}
            {isLoadMoreVisible && (
              <div css={loadMoreWrapperStyles}>
                <Button variant={ButtonVariant.TERTIARY} onClick={handleLoadMore}>
                  {translate('cells.pagination.loadMoreResults')}
                </Button>
              </div>
            )}
            {isLoadMoreErrorVisible && (
              <div css={loadMoreErrorWrapperStyles} role="alert">
                <span css={loadMoreErrorMessageStyles}>{translate('cells.pagination.loadMoreError.heading')}</span>
                <Button variant={ButtonVariant.TERTIARY} onClick={handleLoadMore}>
                  {translate('cells.pagination.loadMoreError.retry')}
                </Button>
              </div>
            )}
          </div>
        </SharedDriveDropzone>
      </CellsSelfUserDriveRoleProvider>
    );
  },
);

ConversationCells.displayName = 'ConversationCells';
