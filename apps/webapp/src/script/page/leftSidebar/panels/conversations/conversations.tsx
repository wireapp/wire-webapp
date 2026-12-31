/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {
  KeyboardEvent as ReactKeyBoardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FunctionComponent,
} from 'react';

import {isNonEmptyString, isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';
import {noop} from 'noop-esm';
import {container} from 'tsyringe';
import {useShallow} from 'zustand/react/shallow';

import {ConversationCallingView} from './conversationCallingView/conversationCallingView';
import {ConversationHeader, conversationsPanelHeadingId} from './conversationHeader/conversationHeader';
import {ConversationListCollapseHandle} from './conversationListCollapseHandle/conversationListCollapseHandle';
import {conversationsSpacerStyles} from './conversations.styles';
import {ConversationSidebar} from './conversationSidebar/conversationSidebar';
import {ConversationsList} from './conversationsList';
import {EmptyConversationList} from './emptyConversationList/emptyConversationList';
import {getGroupParticipantsConversations} from './getGroupParticipantsConversation';
import {getConversationFocusCandidates, getTabConversations, scrollToConversation} from './helpers';
import {useDraftConversations} from './hooks/useDraftConversations';
import {useFolderStore} from './useFoldersStore';
import {
  ConversationListStatus,
  getCanCollapseConversationList,
  getIsConversationListCollapsed,
  isConversationListTab,
  SidebarStatus,
  SidebarTabs,
  useSidebarStore,
} from './useSidebarStore';

import {MeetingNotificationHost} from '../../../../components/meeting/meetingNotificationHost/meetingNotificationHost';
import {Config} from '../../../../config';
import {useConversationFocus} from '../../../../hooks/useConversationFocus';
import {CallState} from '../../../../repositories/calling/callState';
import {createLabel} from '../../../../repositories/conversation/conversationLabelRepository';
import {ConversationRepository} from '../../../../repositories/conversation/conversationRepository';
import {ConversationState} from '../../../../repositories/conversation/conversationState';
import type {Conversation} from '../../../../repositories/entity/conversation';
import {User} from '../../../../repositories/entity/user/user';
import {IntegrationRepository} from '../../../../repositories/integration/integrationRepository';
import {PreferenceNotificationRepository} from '../../../../repositories/notification/preferenceNotificationRepository';
import {PropertiesRepository} from '../../../../repositories/properties/propertiesRepository';
import {SearchRepository} from '../../../../repositories/search/searchRepository';
import {TeamRepository} from '../../../../repositories/team/teamRepository';
import {TeamState} from '../../../../repositories/team/teamState';
import {EventName} from '../../../../repositories/tracking/eventName';
import {UserRepository} from '../../../../repositories/user/userRepository';
import {UserState} from '../../../../repositories/user/userState';
import {generateConversationUrl} from '../../../../router/routeGenerator';
import {setHistoryParam} from '../../../../router/router';
import {createNavigateKeyboard} from '../../../../router/routerBindings';
import {useMatchMedia} from '../../../../uiKit/layout/matchMedia/matchMedia';
import {useKoSubscribableChildren} from '../../../../util/componentUtil';
import {useChannelsFeatureFlag} from '../../../../util/useChannelsFeatureFlag';
import {useMeetingsFeatureFlag} from '../../../../util/useMeetingsFeatureFlag';
import {ListViewModel} from '../../../../viewModel/listViewModel';
import {WebAppEvents} from '../../../../webAppEvents';
import {ANIMATED_PAGE_TRANSITION_DURATION} from '../../../mainContent/mainContent';
import {useApplicationContext} from '../../../rootProvider';
import {useAppMainState, ViewType} from '../../../state';
import {ContentState, ListState, useAppState, isMeetingsContentState} from '../../../useAppState';
import {ListWrapper} from '../listWrapper';
import {Preferences} from '../preferences';
import {StartUI} from '../startUi/startUi';

export const shouldClearDeepLinkForTab = (tab: SidebarTabs): boolean => {
  return ![SidebarTabs.PREFERENCES, SidebarTabs.MEETINGS].includes(tab);
};

type FocusConversation = (conversationId: string) => boolean | 'pending';

type ConversationsProps = {
  callState?: CallState;
  conversationRepository: ConversationRepository;
  conversationState?: ConversationState;
  listViewModel: ListViewModel;
  preferenceNotificationRepository: PreferenceNotificationRepository;
  propertiesRepository: PropertiesRepository;
  selfUser: User;
  teamState?: TeamState;
  userState?: UserState;
  integrationRepository: IntegrationRepository;
  searchRepository: SearchRepository;
  teamRepository: TeamRepository;
  userRepository: UserRepository;
  isConversationListCollapseEnabled: boolean;
};

export const Conversations: FunctionComponent<ConversationsProps> = ({
  integrationRepository,
  searchRepository,
  teamRepository,
  userRepository,
  propertiesRepository,
  conversationRepository,
  preferenceNotificationRepository,
  listViewModel,
  conversationState = container.resolve(ConversationState),
  teamState = container.resolve(TeamState),
  callState = container.resolve(CallState),
  userState = container.resolve(UserState),
  selfUser,
  isConversationListCollapseEnabled,
}: ConversationsProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [conversationListRef, setConversationListRef] = useState<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const focusConversationRef = useRef<FocusConversation>(() => {
    return false;
  });
  const cancelPendingFocusRef = useRef<(() => void) | null>(null);
  const focusConversation = useCallback((conversationId: string) => {
    return focusConversationRef.current(conversationId);
  }, []);

  const {
    currentTab,
    status: sidebarStatus,
    setStatus: setSidebarStatus,
    conversationListStatus,
    setConversationListStatus,
    setCurrentTab,
    resetDisabledFeatureTabs,
  } = useSidebarStore(
    useShallow(state => {
      return state;
    }),
  );
  const {isChannelsEnabled} = useChannelsFeatureFlag();
  const [conversationsFilter, setConversationsFilter] = useState<string>('');
  const [searchResetToken, setSearchResetToken] = useState(0);
  const {classifiedDomains, isTeam} = useKoSubscribableChildren(teamState, ['classifiedDomains', 'isTeam']);
  const {canViewMeetings} = useMeetingsFeatureFlag();
  const {connectRequests} = useKoSubscribableChildren(userState, ['connectRequests']);
  const {notifications} = useKoSubscribableChildren(preferenceNotificationRepository, ['notifications']);

  const {isTemporaryGuest} = useKoSubscribableChildren(selfUser, ['isTemporaryGuest']);

  const {
    activeConversation,
    unreadConversations,
    archivedConversations,
    groupConversations,
    directConversations,
    visibleConversations,
    channelConversations,
    channelAndGroupConversations,
  } = useKoSubscribableChildren(conversationState, [
    'activeConversation',
    'archivedConversations',
    'groupConversations',
    'directConversations',
    'unreadConversations',
    'visibleConversations',
    'channelConversations',
    'channelAndGroupConversations',
  ]);

  const conversations = useMemo(() => {
    return visibleConversations;
  }, [visibleConversations]);

  const {activeCalls} = useKoSubscribableChildren(callState, ['activeCalls']);

  const {conversationLabelRepository} = conversationRepository;
  const {labels} = useKoSubscribableChildren(conversationLabelRepository, ['labels']);
  const favoriteLabel = conversationLabelRepository.getFavoriteLabel();

  const favoriteConversations = useMemo(() => {
    if (favoriteLabel === undefined) {
      return [];
    }
    return conversationLabelRepository.getLabelConversations(favoriteLabel, conversations);
  }, [conversationLabelRepository, conversations, favoriteLabel]);

  const isPreferences = currentTab === SidebarTabs.PREFERENCES;
  const isCells = currentTab === SidebarTabs.CELLS;
  const isMeetings = currentTab === SidebarTabs.MEETINGS;

  const showSearchInput = isConversationListTab(currentTab);

  const {setCurrentView} = useAppMainState(
    useShallow(state => {
      return state.responsiveView;
    }),
  );
  const {openFolder, closeFolder, expandedFolder, isFoldersTabOpen, toggleFoldersTab} = useFolderStore(
    useShallow(state => {
      return state;
    }),
  );
  // false when screen is larger than 1000px
  // true when screen is smaller than 1000px
  const isScreenLessThanMdBreakpoint = useMatchMedia('(max-width: 1000px)');
  const isSideBarOpen = sidebarStatus === SidebarStatus.OPEN;
  const canCollapseConversationList = getCanCollapseConversationList({
    isFeatureEnabled: isConversationListCollapseEnabled,
    currentTab,
    isScreenLessThanMdBreakpoint,
  });
  const isConversationListCollapsed = getIsConversationListCollapsed({
    isFeatureEnabled: isConversationListCollapseEnabled,
    currentTab,
    isScreenLessThanMdBreakpoint,
    conversationListStatus,
  });

  useEffect(() => {
    if (isScreenLessThanMdBreakpoint) {
      setSidebarStatus(SidebarStatus.CLOSED);
      amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.UI.SIDEBAR_COLLAPSE);
    }
  }, [isScreenLessThanMdBreakpoint, setSidebarStatus]);

  // Get conversations with drafts for the draft filter
  const allConversations = [...conversations, ...archivedConversations];
  const draftConversations = useDraftConversations(allConversations);

  const searchInputPlaceholders = {
    searchConversations: translate('searchConversations'),
    searchGroupConversations: translate('searchGroupConversations'),
    searchChannelConversations: translate('searchChannelConversations'),
    searchDirectConversations: translate('searchDirectConversations'),
    searchFavoriteConversations: translate('searchFavoriteConversations'),
    searchArchivedConversations: translate('searchArchivedConversations'),
    searchUnreadConversations: translate('searchUnreadConversations'),
    searchMentionsConversations: translate('searchMentionsConversations'),
    searchRepliesConversations: translate('searchRepliesConversations'),
    searchDraftsConversations: translate('searchDraftsConversations'),
    searchPingsConversations: translate('searchPingsConversations'),
  };

  type GetTabConversationsForFilterResult = {conversations: Conversation[]; searchInputPlaceholder: string};
  const getTabConversationsForFilter = (filter: string): GetTabConversationsForFilterResult => {
    return getTabConversations({
      currentTab,
      conversations,
      conversationsFilter: filter,
      archivedConversations,
      groupConversations,
      directConversations,
      favoriteConversations,
      channelConversations,
      isChannelsEnabled,
      channelAndGroupConversations,
      draftConversations,
      searchInputPlaceholders,
    });
  };
  const {conversations: currentTabConversations, searchInputPlaceholder} =
    getTabConversationsForFilter(conversationsFilter);

  const currentFolder = labels
    .map(label => {
      return createLabel(label.name, conversationLabelRepository.getLabelConversations(label), label.id);
    })
    .find(folder => {
      return folder.id === expandedFolder;
    });

  const groupParticipantsConversations = getGroupParticipantsConversations({
    currentTab,
    conversationRepository,
    searchRepository,
    conversationsFilter,
    favoriteConversations,
    conversations: currentTabConversations,
    currentFolder,
    archivedConversations,
  });

  const isGroupParticipantsVisible =
    isNonEmptyString(conversationsFilter) &&
    ![SidebarTabs.DIRECTS, SidebarTabs.GROUPS, SidebarTabs.FAVORITES].includes(currentTab) &&
    groupParticipantsConversations.length > 0;

  const conversationsForFocus = useMemo(() => {
    return getConversationFocusCandidates({
      conversations: currentTabConversations,
      conversationsFilter,
      currentFolder,
      currentTab,
      groupParticipantsConversations,
      isGroupParticipantsVisible,
    });
  }, [
    currentTab,
    currentTabConversations,
    conversationsFilter,
    currentFolder,
    groupParticipantsConversations,
    isGroupParticipantsVisible,
  ]);
  const hasSearchTabResult = (query: string): boolean => {
    const queryConversations = getTabConversationsForFilter(query).conversations;
    const queryGroupParticipants = getGroupParticipantsConversations({
      currentTab,
      conversationRepository,
      searchRepository,
      conversationsFilter: query,
      favoriteConversations,
      conversations: queryConversations,
      currentFolder,
      archivedConversations,
    });
    const isQueryGroupParticipantsVisible =
      isNonEmptyString(query) &&
      ![SidebarTabs.DIRECTS, SidebarTabs.GROUPS, SidebarTabs.FAVORITES].includes(currentTab) &&
      queryGroupParticipants.length > 0;

    return (
      getConversationFocusCandidates({
        conversations: queryConversations,
        conversationsFilter: query,
        currentFolder,
        currentTab,
        groupParticipantsConversations: queryGroupParticipants,
        isGroupParticipantsVisible: isQueryGroupParticipantsVisible,
      }).length > 0
    );
  };

  const {
    currentFocus,
    focusMountedConversation,
    handleKeyDown,
    registerConversationElement,
    resetConversationFocus,
    setCurrentFocus,
  } = useConversationFocus(conversationsForFocus, conversationsFilter, focusConversation);

  const showConnectionRequests = [SidebarTabs.RECENT, SidebarTabs.DIRECTS].includes(currentTab);
  const hasVisibleConnectionRequests = connectRequests.length > 0 && showConnectionRequests;
  const hasVisibleConversations = currentTabConversations.length > 0;
  const hasNoVisibleConversations = !hasVisibleConversations && !hasVisibleConnectionRequests;

  const hasEmptyConversationsList =
    !isGroupParticipantsVisible &&
    ((showSearchInput && hasNoVisibleConversations) ||
      (hasNoVisibleConversations && currentTab !== SidebarTabs.ARCHIVES));

  const toggleSidebar = useCallback(() => {
    if (isFoldersTabOpen) {
      toggleFoldersTab();
    }

    setSidebarStatus(isSideBarOpen ? SidebarStatus.CLOSED : SidebarStatus.OPEN);
    amplify.publish(
      WebAppEvents.ANALYTICS.EVENT,
      isSideBarOpen ? EventName.UI.SIDEBAR_COLLAPSE : EventName.UI.SIDEBAR_UNCOLLAPSE,
    );
  }, [isFoldersTabOpen, isSideBarOpen, setSidebarStatus, toggleFoldersTab]);

  const expandConversationList = useCallback(() => {
    if (!isConversationListCollapsed) {
      return;
    }

    setConversationListStatus(ConversationListStatus.EXPANDED);
    amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.UI.CONVERSATION_LIST_UNCOLLAPSE);
  }, [isConversationListCollapsed, setConversationListStatus]);

  const toggleConversationList = (): void => {
    const willCollapse = conversationListStatus === ConversationListStatus.EXPANDED;
    setConversationListStatus(willCollapse ? ConversationListStatus.COLLAPSED : ConversationListStatus.EXPANDED);
    amplify.publish(
      WebAppEvents.ANALYTICS.EVENT,
      willCollapse ? EventName.UI.CONVERSATION_LIST_COLLAPSE : EventName.UI.CONVERSATION_LIST_UNCOLLAPSE,
    );
  };

  useEffect(() => {
    const handleConversationShow = (conversation?: Conversation): void => {
      if (isNullOrUndefined(conversation)) {
        return;
      }

      if (
        [SidebarTabs.CONNECT, SidebarTabs.PREFERENCES, SidebarTabs.CELLS, SidebarTabs.MEETINGS].includes(currentTab)
      ) {
        return;
      }

      const includesConversation = currentTabConversations.includes(conversation);

      if (!includesConversation) {
        setCurrentTab(SidebarTabs.RECENT);
      }
    };

    amplify.subscribe(WebAppEvents.CONVERSATION.SHOW, handleConversationShow);
    return () => {
      return amplify.unsubscribe(WebAppEvents.CONVERSATION.SHOW, handleConversationShow);
    };
  }, [currentTab, currentTabConversations, setCurrentTab]);

  useEffect(() => {
    if (
      !isNullOrUndefined(activeConversation) &&
      !activeConversation.isMeeting() &&
      !conversationState.isVisible(activeConversation)
    ) {
      // If the active conversation is not visible, switch to the recent view
      listViewModel.contentViewModel.loadPreviousContent();
    }
  }, [activeConversation, conversationState, listViewModel.contentViewModel, conversations.length]);

  useEffect(() => {
    if (isNullOrUndefined(activeConversation)) {
      return noop;
    }

    amplify.subscribe(WebAppEvents.CONTENT.EXPAND_FOLDER, openFolder);

    return () => {
      amplify.unsubscribe(WebAppEvents.CONTENT.EXPAND_FOLDER, openFolder);
    };
  }, [activeConversation, openFolder]);

  const onSearch = useCallback(
    (searchValue: string) => {
      setConversationsFilter(searchValue);
      conversationListRef?.scrollTo(0, 0);
    },
    [conversationListRef],
  );

  const activateSearchResult = useCallback(
    (event: ReactKeyBoardEvent<HTMLInputElement>) => {
      const firstResult = conversationsForFocus[0];
      if (isNullOrUndefined(firstResult)) {
        return false;
      }

      createNavigateKeyboard(generateConversationUrl(firstResult.qualifiedId), true)(event);
      scrollToConversation(firstResult.id);
      return true;
    },
    [conversationsForFocus],
  );

  const focusSearchResult = useCallback(
    (event: ReactKeyBoardEvent<HTMLInputElement>) => {
      const firstResult = conversationsForFocus[0];
      if (!isNonEmptyString(conversationsFilter) || isNullOrUndefined(firstResult)) {
        return;
      }

      const wasMounted = focusMountedConversation(firstResult.id);
      const wasFocused = wasMounted || focusConversation(firstResult.id);
      if (wasFocused === false) {
        return;
      }

      event.preventDefault();
      if (wasMounted) {
        setCurrentFocus(firstResult.id);
      }
    },
    [conversationsFilter, conversationsForFocus, focusConversation, focusMountedConversation, setCurrentFocus],
  );

  const clearConversationFilter = useCallback(() => {
    setConversationsFilter('');
    setSearchResetToken(previous => {
      return previous + 1;
    });
  }, []);

  const switchList = listViewModel.switchList;
  const switchContent = listViewModel.contentViewModel.switchContent;

  const onExitPreferences = useCallback(
    (loadPreviousContent = true) => {
      setCurrentView(ViewType.MOBILE_LEFT_SIDEBAR);
      switchList(ListState.CONVERSATIONS, loadPreviousContent);
      switchContent(ContentState.CONVERSATION);
    },
    [setCurrentView, switchList, switchContent],
  );

  const closeMeetingConversation = useCallback((): void => {
    if (conversationState.activeConversation()?.isMeeting() === true) {
      conversationState.activeConversation(undefined);
    }
  }, [conversationState]);

  const closeTemporaryGuestPreferences = useCallback(() => {
    const {preferencesReturnContentState} = useAppState.getState();
    if (isMeetingsContentState(preferencesReturnContentState)) {
      listViewModel.openMeetingsList();
      return;
    }
    onExitPreferences();
  }, [listViewModel, onExitPreferences]);

  const changeTab = useCallback(
    (nextTab: SidebarTabs, folderId?: string) => {
      if (!isNonEmptyString(folderId)) {
        closeFolder();
      }

      if (nextTab === SidebarTabs.ARCHIVES) {
        // will eventually load missing events from the db
        fireAndForgetInvoker.fireAndForget(async () => {
          await conversationRepository.updateArchivedConversations();
        });
      }

      if (nextTab === SidebarTabs.MEETINGS && !canViewMeetings) {
        return;
      }

      if (nextTab !== SidebarTabs.MEETINGS) {
        closeMeetingConversation();
      }

      clearConversationFilter();
      setCurrentTab(nextTab);

      const {listState} = useAppState.getState();
      const isSwitchingConversationListTab = listState === ListState.CONVERSATIONS && isConversationListTab(nextTab);

      if (shouldClearDeepLinkForTab(nextTab) && !isSwitchingConversationListTab) {
        setHistoryParam('/');

        if (nextTab !== SidebarTabs.CELLS && nextTab !== SidebarTabs.MEETINGS) {
          onExitPreferences(isConversationListTab(nextTab));
        }
      }

      if (nextTab === SidebarTabs.CELLS) {
        switchList(ListState.CELLS);
        switchContent(ContentState.CELLS);
      }

      if (nextTab === SidebarTabs.MEETINGS) {
        listViewModel.openMeetingsList();
      }
    },
    [
      conversationRepository,
      closeFolder,
      onExitPreferences,
      switchList,
      switchContent,
      canViewMeetings,
      clearConversationFilter,
      closeMeetingConversation,
      setCurrentTab,
      listViewModel,
      fireAndForgetInvoker,
    ],
  );

  useEffect(() => {
    const openFavorites = (): void => {
      return changeTab(SidebarTabs.FAVORITES);
    };
    conversationLabelRepository.addEventListener('conversation-favorited', openFavorites);
    return () => {
      conversationLabelRepository.removeEventListener('conversation-favorited', openFavorites);
    };
  }, [changeTab, conversationLabelRepository]);

  const isAdvancedFiltersEnabled = Config.getConfig().FEATURE.ENABLE_ADVANCED_FILTERS;

  useEffect(() => {
    if (!isAdvancedFiltersEnabled) {
      resetDisabledFeatureTabs();
    }
  }, [isAdvancedFiltersEnabled, resetDisabledFeatureTabs]);

  useEffect(() => {
    if (!canViewMeetings && currentTab === SidebarTabs.MEETINGS) {
      closeMeetingConversation();
      setCurrentTab(SidebarTabs.RECENT);
      switchList(ListState.CONVERSATIONS);
      switchContent(ContentState.CONVERSATION);
      setHistoryParam('/');
    }
  }, [currentTab, canViewMeetings, closeMeetingConversation, setCurrentTab, switchContent, switchList]);

  const onClickPreferences = useCallback(
    (itemId: ContentState) => {
      listViewModel.openPreferences(itemId);
      setCurrentView(ViewType.MOBILE_CENTRAL_COLUMN);

      setTimeout(() => {
        const centerColumn = document.getElementById('center-column');
        const nextElementToFocus = centerColumn?.querySelector("[tabindex='0']") as HTMLElement | null;
        nextElementToFocus?.focus();
      }, ANIMATED_PAGE_TRANSITION_DURATION + 1);
    },
    [listViewModel, setCurrentView],
  );

  const jumpToRecentSearch = useCallback(() => {
    switchList(ListState.CONVERSATIONS);
    setCurrentTab(SidebarTabs.RECENT);
  }, [switchList, setCurrentTab]);

  let conversationsPanelContent;
  if (isCells || isMeetings) {
    conversationsPanelContent = null;
  } else if (isPreferences) {
    conversationsPanelContent = (
      <Preferences
        onPreferenceItemClick={onClickPreferences}
        teamRepository={teamRepository}
        preferenceNotificationRepository={preferenceNotificationRepository}
        {...(isTemporaryGuest && {
          onClose: closeTemporaryGuestPreferences,
        })}
      />
    );
  } else {
    conversationsPanelContent = (
      <>
        {currentTab === SidebarTabs.CONNECT && (
          <StartUI
            conversationRepository={conversationRepository}
            searchRepository={searchRepository}
            teamRepository={teamRepository}
            integrationRepository={integrationRepository}
            mainViewModel={listViewModel.mainViewModel}
            userRepository={userRepository}
            isFederated={listViewModel.isFederated}
            selfUser={selfUser}
          />
        )}

        {hasEmptyConversationsList && (
          <EmptyConversationList currentTab={currentTab} onChangeTab={changeTab} searchValue={conversationsFilter} />
        )}

        {showSearchInput && (
          <ConversationsList
            conversationsFilter={conversationsFilter}
            currentFolder={currentFolder}
            conversationLabelRepository={conversationLabelRepository}
            callState={callState}
            currentFocus={currentFocus}
            listViewModel={listViewModel}
            connectRequests={showConnectionRequests ? connectRequests : []}
            handleArrowKeyDown={handleKeyDown}
            conversationState={conversationState}
            conversations={currentTabConversations}
            conversationFocusCandidates={conversationsForFocus}
            resetConversationFocus={resetConversationFocus}
            clearSearchFilter={clearConversationFilter}
            isEmpty={hasEmptyConversationsList}
            groupParticipantsConversations={groupParticipantsConversations}
            isGroupParticipantsVisible={isGroupParticipantsVisible}
            focusConversationRef={focusConversationRef}
            cancelPendingFocusRef={cancelPendingFocusRef}
            registerConversationElement={registerConversationElement}
            focusMountedConversation={focusMountedConversation}
            onConversationFocused={setCurrentFocus}
          />
        )}
      </>
    );
  }

  return (
    <div className="conversations-wrapper">
      <div className="conversations-sidebar-spacer" css={conversationsSpacerStyles(isScreenLessThanMdBreakpoint)} />
      <ListWrapper
        id="conversations"
        headerElement={
          <ConversationHeader
            key={`${currentTab}:${currentFolder?.id ?? ''}:${searchResetToken}`}
            currentFolder={currentFolder}
            currentTab={currentTab}
            selfUser={selfUser}
            showSearchInput={(showSearchInput && hasVisibleConversations) || isNonEmptyString(conversationsFilter)}
            searchValue={conversationsFilter}
            onSearchChange={onSearch}
            searchInputPlaceholder={searchInputPlaceholder}
            onSearchEnterClick={activateSearchResult}
            onSearchTab={focusSearchResult}
            hasSearchTabResult={hasSearchTabResult}
            onBeforeSearchTab={() => {
              return cancelPendingFocusRef.current?.();
            }}
            jumpToRecentSearch={jumpToRecentSearch}
            searchInputRef={searchInputRef}
            isListCollapsed={isConversationListCollapsed}
            onExpandList={expandConversationList}
          />
        }
        conversationListRef={conversationListRef}
        setConversationListRef={setConversationListRef}
        hasHeader={!isPreferences}
        panelOverlay={
          canCollapseConversationList ? (
            <ConversationListCollapseHandle
              isCollapsed={isConversationListCollapsed}
              panelId="conversations"
              onToggle={toggleConversationList}
            />
          ) : null
        }
        hideFooter={isConversationListCollapsed}
        ariaLabelledBy={conversationsPanelHeadingId}
        panelAttributes={{'data-list-collapsed': isConversationListCollapsed}}
        sidebar={
          !isTemporaryGuest && (
            <ConversationSidebar
              isOpen={isSideBarOpen}
              toggleOpen={toggleSidebar}
              isScreenLessThanMdBreakpoint={isScreenLessThanMdBreakpoint}
              selfUser={selfUser}
              conversationState={conversationState}
              isTeam={isTeam}
              changeTab={changeTab}
              currentTab={currentTab}
              groupConversations={groupConversations}
              directConversations={directConversations}
              unreadConversations={unreadConversations}
              favoriteConversations={favoriteConversations}
              archivedConversations={archivedConversations}
              draftConversations={draftConversations}
              conversationRepository={conversationRepository}
              onClickPreferences={onClickPreferences}
              showNotificationsBadge={notifications.length > 0}
              channelConversations={channelConversations}
            />
          )
        }
        footer={
          <ConversationCallingView
            activeCalls={activeCalls}
            listViewModel={listViewModel}
            classifiedDomains={classifiedDomains}
            propertiesRepository={propertiesRepository}
          />
        }
        notificationHost={<MeetingNotificationHost isStandalone={false} />}
      >
        {conversationsPanelContent}
      </ListWrapper>
    </div>
  );
};
