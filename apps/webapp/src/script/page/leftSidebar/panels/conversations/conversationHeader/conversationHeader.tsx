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

import {KeyboardEvent, MutableRefObject, useEffect, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {amplify} from 'amplify';

import {
  button,
  collapsedHeader,
  collapsedIconButton,
  collapsedIconRow,
  header,
  label,
  closeIconStyles,
  searchIconStyles,
  searchInputStyles,
  searchInputWrapperStyles,
} from './conversationHeader.styles';

import * as Icon from '../../../../../components/icon';
import {useCreateConversationModal} from '../../../../../components/modals/createConversation/hooks/useCreateConversationModal';
import {ConversationLabel} from '../../../../../repositories/conversation/conversationLabelRepository';
import {User} from '../../../../../repositories/entity/user/user';
import {generatePermissionHelpers} from '../../../../../repositories/user/userPermission';
import {CircleCloseIcon} from '../../../../../uiKit/dataDisplay/icon/circleCloseIcon';
import {SearchIcon} from '../../../../../uiKit/dataDisplay/icon/searchIcon';
import {IconButton} from '../../../../../uiKit/inputs/iconButton/iconButton';
import {Input} from '../../../../../uiKit/inputs/input/input';
import {handleEnterDown, handleEscDown, isTabKey} from '../../../../../util/keyboardUtil';
import {useChannelsFeatureFlag} from '../../../../../util/useChannelsFeatureFlag';
import {WebAppEvents} from '../../../../../webAppEvents';
import {useApplicationContext} from '../../../../rootProvider';
import {useConversationSearch} from '../hooks/useConversationSearch';
import {SidebarTabs} from '../useSidebarStore';

export const conversationsPanelHeadingId = 'conversations-heading';

const focusSearchInputRef = (searchInputRef: MutableRefObject<HTMLInputElement | null>): void => {
  requestAnimationFrame(() => {
    searchInputRef.current?.focus();
  });
};

interface ConversationHeaderProps {
  currentTab: SidebarTabs;
  selfUser: User;
  showSearchInput?: boolean;
  searchValue: string;
  onSearchChange: (searchValue: string) => void;
  searchInputPlaceholder: string;
  currentFolder?: ConversationLabel;
  onSearchEnterClick: (event: KeyboardEvent<HTMLInputElement>) => boolean;
  onSearchTab: (event: KeyboardEvent<HTMLInputElement>) => void;
  hasSearchTabResult: (query: string) => boolean;
  onBeforeSearchTab: () => void;
  jumpToRecentSearch: () => void;
  searchInputRef: MutableRefObject<HTMLInputElement | null>;
  isListCollapsed?: boolean;
  onExpandList?: () => void;
}

export const ConversationHeaderComponent: FunctionComponent<ConversationHeaderProps> = ({
  currentTab,
  selfUser,
  showSearchInput = false,
  searchValue,
  onSearchChange,
  currentFolder,
  searchInputPlaceholder,
  onSearchEnterClick,
  onSearchTab,
  hasSearchTabResult,
  onBeforeSearchTab,
  jumpToRecentSearch,
  searchInputRef,
  isListCollapsed = false,
  onExpandList,
}: ConversationHeaderProps) => {
  const {translate, clock} = useApplicationContext();
  const {inputValue, changeInput, clear, enter, tab} = useConversationSearch({
    clock,
    filter: searchValue,
    onSearch: onSearchChange,
    onEnter: onSearchEnterClick,
    onTab: onSearchTab,
    hasTabResult: hasSearchTabResult,
    onBeforeTab: onBeforeSearchTab,
  });
  const {canCreateGroupConversation} = generatePermissionHelpers(selfUser.teamRole());
  const {canCreateChannels, isChannelsEnabled} = useChannelsFeatureFlag();
  const canExternalUserCreateChannel = canCreateChannels && isChannelsEnabled && selfUser.isExternal();
  const {showModal} = useCreateConversationModal();
  const isFolderView = currentTab === SidebarTabs.FOLDER;

  const conversationsHeaderTitle: Partial<Record<SidebarTabs, string>> = {
    [SidebarTabs.RECENT]: translate('conversationViewAllConversations'),
    [SidebarTabs.FAVORITES]: translate('conversationLabelFavorites'),
    [SidebarTabs.GROUPS]: translate('conversationLabelGroups'),
    [SidebarTabs.CHANNELS]: translate('conversationLabelChannels'),
    [SidebarTabs.DIRECTS]: translate('conversationLabelDirects'),
    [SidebarTabs.FOLDER]: translate('folderViewTooltip'),
    [SidebarTabs.ARCHIVES]: translate('conversationFooterArchive'),
    [SidebarTabs.CONNECT]: translate('searchConnect'),
    [SidebarTabs.MEETINGS]: translate('meetings.navigation.title'),
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    handleEscDown(event, clear);
    handleEnterDown(event, () => {
      return enter(event);
    });

    if (!event.shiftKey && isTabKey(event)) {
      tab(event);
    }
  };

  useEffect(() => {
    const onSearchShortcut = (): void => {
      onExpandList?.();
      jumpToRecentSearch();
      focusSearchInputRef(searchInputRef);
    };

    amplify.subscribe(WebAppEvents.SHORTCUT.SEARCH, onSearchShortcut);

    return () => {
      amplify.unsubscribe(WebAppEvents.SHORTCUT.SEARCH, onSearchShortcut);
    };
  }, [jumpToRecentSearch, onExpandList, searchInputRef]);

  const showCreateConversationModal = (): void => {
    if (isChannelsEnabled && canCreateChannels) {
      showModal();
    } else {
      amplify.publish(WebAppEvents.CONVERSATION.CREATE_GROUP, 'conversation_details');
    }
  };

  const handleCollapsedSearchClick = (): void => {
    onExpandList?.();
    focusSearchInputRef(searchInputRef);
  };

  const showCreateButton =
    currentTab !== SidebarTabs.ARCHIVES && (canCreateGroupConversation() || canExternalUserCreateChannel);

  const headerTitle =
    isFolderView && !isNullOrUndefined(currentFolder) ? currentFolder.name : conversationsHeaderTitle[currentTab];

  if (isListCollapsed) {
    return (
      <>
        <h2 id={conversationsPanelHeadingId} className="visually-hidden">
          {headerTitle}
        </h2>

        <div css={collapsedHeader}>
          {showSearchInput && (
            <div css={collapsedIconRow}>
              <IconButton
                onClick={handleCollapsedSearchClick}
                data-uie-name="search-conversations"
                css={collapsedIconButton}
                title={searchInputPlaceholder}
              >
                <SearchIcon width={14} height={14} />
              </IconButton>
            </div>
          )}

          {showCreateButton && (
            <div css={collapsedIconRow}>
              <IconButton
                onClick={showCreateConversationModal}
                data-uie-name="go-create-group"
                css={collapsedIconButton}
                title={translate('conversationDetailsActionCreateGroup')}
              >
                <Icon.PlusIcon />
              </IconButton>
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <div css={header}>
        <h2 id={conversationsPanelHeadingId} css={label} data-uie-name="conversation-list-header-title">
          {headerTitle}
        </h2>

        {showCreateButton && (
          <IconButton
            onClick={showCreateConversationModal}
            data-uie-name="go-create-group"
            css={button}
            title={translate('conversationDetailsActionCreateGroup')}
          >
            <Icon.PlusIcon />
          </IconButton>
        )}
      </div>

      {showSearchInput && (
        <Input
          onKeyDown={onKeyDown}
          ref={searchInputRef}
          className="label-1"
          value={inputValue}
          onChange={event => {
            return changeInput(event.currentTarget.value);
          }}
          startContent={<SearchIcon width={14} height={14} css={searchIconStyles} />}
          endContent={
            inputValue.length > 0 ? (
              <CircleCloseIcon className="cursor-pointer" onClick={clear} css={closeIconStyles} />
            ) : null
          }
          inputCSS={searchInputStyles}
          wrapperCSS={searchInputWrapperStyles}
          placeholder={searchInputPlaceholder}
          data-uie-name="search-conversations"
        />
      )}
    </>
  );
};

export const ConversationHeader = ConversationHeaderComponent;
